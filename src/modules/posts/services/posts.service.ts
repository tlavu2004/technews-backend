import cloudinary from 'cloudinary';
import { createHash } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { reply, QueryParams, InputBody, RouteParams, UploadedImage, AuthenticatedUser } from '../../../common/http.js';
import Post, { publicPostFilter } from "../models/post.model.js";
import User from '../../users/models/user.model.js';
import Comment from "../../comments/models/comment.model.js";
import mongoose from 'mongoose';
import Tag from "../../tags/models/tag.model.js"; // Ensure Tag model is imported
import Media from '../../media/models/avatar-upload.model.js';
import { syncPostImages } from '../../media/services/media-lifecycle.js';
import Category from '../../categories/models/category.model.js';

const reviewerRoles = ['ADMIN', 'MANAGER'];
const editorialFields = ['title', 'content', 'thumbnail', 'thumbnailPublicId', 'categoryId', 'tagsId'] as const;

@Injectable()
export class PostsService {
  private readablePosts(user?: AuthenticatedUser): mongoose.FilterQuery<unknown> {
    const active = { isDeleted: { $ne: true } };
    if (user?.role === 'ADMIN' || user?.role === 'MANAGER') return active;
    if (!user) return publicPostFilter;
    return { ...active, $or: [publicPostFilter, { authorId: user._id }] };
  }

  private otherReviewer(user: AuthenticatedUser) {
    return User.exists({ _id: { $ne: user._id }, role: { $in: reviewerRoles }, isBanned: { $ne: true } });
  }

  private reviewVersion(post: InstanceType<typeof Post>) {
    return post.revision?._id.toString() ?? post.submissionVersion ?? post._id.toString();
  }

  private workingCopy(post: InstanceType<typeof Post>, user: AuthenticatedUser, hasOtherReviewer = false) {
    const revision = post.revision;
    const self = (revision?.editorId ?? post.authorId?._id)?.equals(user._id);
    return {
      ...post.toJSON(),
      reviewVersion: this.reviewVersion(post),
      ...(revision && {
        title: revision.title, content: revision.content, thumbnail: revision.thumbnail,
        categoryId: revision.categoryId, tagsId: revision.tagsId,
        status: revision.status, rejectionReason: revision.rejectionReason,
        revisionId: revision._id,
      }),
      approvalEligibility: self ? (hasOtherReviewer ? 'OTHER_REVIEWER_REQUIRED' : 'REASON_REQUIRED') : 'ALLOWED',
    };
  }

  async getWorkingCopy({ id }: RouteParams, user: AuthenticatedUser) {
    if (!mongoose.isObjectIdOrHexString(id)) return reply(404, { success: false, message: 'Post not found' });
    const reviewer = reviewerRoles.includes(user.role);
    const post = await Post.findOne({
      _id: id, isDeleted: { $ne: true }, ...(reviewer ? {} : { authorId: user._id }),
    }).select('+revision')
      .populate('authorId', 'username profile isBanned')
      .populate('categoryId', 'name slug').populate('tagsId', 'name slug')
      .populate('revision.categoryId', 'name slug').populate('revision.tagsId', 'name slug');
    if (!post) return reply(404, { success: false, message: 'Post not found' });
    return reply(200, { success: true, data: this.workingCopy(post, user, reviewer && Boolean(await this.otherReviewer(user))) });
  }

  async searchPosts(query: QueryParams, body: InputBody, user?: AuthenticatedUser) {
    try {
        const size = parseInt(query.size) || 10;  // Default size is 10
        const page = parseInt(query.page) || 1;  // Default page number is 1
        const sortField = query.sortField || 'createdAt';  // Default sorting is by createdAt
        const sortType = query.sortType === 'desc' ? -1 : 1;  // Default sorting type is ascending
        const cursorMode = query.cursor !== undefined;
        const invalidCursor = () => reply(400, { success: false, code: 'INVALID_FEED_CURSOR', message: 'Invalid feed cursor or pagination options' });
        if (cursorMode && (typeof query.cursor !== 'string' || query.cursor.length > 160 ||
            sortField !== 'createdAt' || (query.sortType !== 'asc' && query.sortType !== 'desc') || query.page !== undefined ||
            (query.size !== undefined && (!/^\d+$/.test(query.size) || size < 1 || size > 50 || Number(query.size) !== size)) ||
            body.reviewMode || body.workingCopies || body.hiddenOnly || body.isBookmarked || body.bookmarkedByUserId)) {
            return invalidCursor();
        }

        // Building the filter object from the request body
        const filter: mongoose.FilterQuery<unknown> = {};

        // Handling search for fields that might need regex
        if (body.search && body.search.trim()) {  // Filter for searchQuery
            const searchRegex = { $regex: body.search, $options: 'i' };  // Case-insensitive search
            filter.$or = [
                { title: searchRegex },
                { content: searchRegex }            ];
        }

        if (body.title && body.title.trim()) {  // Filter for title
            filter.title = { $regex: body.title, $options: 'i' };  // Case-insensitive search
        }

        if (body.content && body.content.trim()) {  // Filter for content
            filter.content = { $regex: body.content, $options: 'i' };  // Case-insensitive search
        }

        if (body.authorId) {  // Filter for authorId
            filter.authorId = body.authorId;
        }

        if (body.categoryIds && body.categoryIds.length > 0) {  // Filter for multiple categories
            filter.categoryId = { $in: body.categoryIds };
        }

        if (body.tagIds && body.tagIds.length > 0) {  // Filter for multiple tags
            filter.tagsId = { $in: body.tagIds };
        }

        if (body.status) {  // Filter for status
            filter.status = Array.isArray(body.status) ? { $in: body.status } : body.status;
        }

        if (body.startDate && body.endDate) {  // Filter for createdAt within a time range
            filter.createdAt = { $gte: new Date(body.startDate), $lte: new Date(body.endDate) };
        } else if (body.startDate) {
            filter.createdAt = { $gte: new Date(body.startDate) };
        } else if (body.endDate) {
            filter.createdAt = { $lte: new Date(body.endDate) };
        }

        const reviewMode = body.reviewMode === true;
        if (reviewMode && (!user || !reviewerRoles.includes(user.role))) {
            return reply(403, { success: false, message: 'Reviewer role required' });
        }
        const workingCopies = Boolean(user && (reviewMode ||
            (body.workingCopies === true && typeof body.authorId === 'string' && user._id.equals(body.authorId))));
        if (reviewMode && body.hiddenOnly === true) filter.isHidden = true;
        const visibility = !workingCopies && user && reviewerRoles.includes(user.role)
            ? { ...this.readablePosts(user), isHidden: { $ne: true } }
            : this.readablePosts(user);
        let queryFilter: mongoose.FilterQuery<unknown> = { $and: [filter, visibility] };

        // Check if the request includes a userId for bookmarked posts
        if (body.bookmarkedByUserId) {
            if (!user?._id.equals(body.bookmarkedByUserId)) {
                return reply(403, { success: false, message: 'Access denied. Bookmark owner required.' });
            }
            filter._id = { $in: user.bookmarkedPosts };
            filter.isHidden = { $ne: true };
        }

        if (workingCopies) {
            const revisionFields = ['title', 'content', 'categoryId', 'tagsId', 'status'];
            const draftFilter = Object.fromEntries(Object.entries(filter).map(([key, value]) => [
                revisionFields.includes(key) ? 'revision.' + key : key,
                key === '$or' ? [{ 'revision.title': value[0].title }, { 'revision.content': value[1].content }] : value,
            ]));
            queryFilter = { $and: [visibility, { $or: [
                { ...filter, revision: { $exists: false } },
                { ...draftFilter, 'revision._id': { $exists: true } },
            ] }] };
        }

        const filterHash = cursorMode
            ? createHash('sha256').update(JSON.stringify({ filter, sortType })).digest('base64url')
            : '';
        if (cursorMode) {
            queryFilter = { $and: [filter, publicPostFilter] };
            if (query.cursor) {
                const [timestamp, id, hash, extra] = query.cursor.split('.');
                const createdAt = new Date(Number(timestamp));
                if (!/^\d{1,16}$/.test(timestamp) || !Number.isFinite(createdAt.getTime()) ||
                    !id || !mongoose.isObjectIdOrHexString(id) || hash !== filterHash || extra !== undefined) {
                    return invalidCursor();
                }
                const after = sortType === -1 ? '$lt' : '$gt';
                queryFilter.$and!.push({ $or: [
                    { createdAt: { [after]: createdAt } },
                    { createdAt, _id: { [after]: new mongoose.Types.ObjectId(id) } },
                ] });
            }
        }

        const postsQuery = Post.find(queryFilter)
                                .skip(cursorMode ? 0 : (page - 1) * size)
                                .limit(cursorMode ? size + 1 : size)
                                .sort(cursorMode ? { createdAt: sortType, _id: sortType } : { [sortField]: sortType, _id: sortType })
                                .populate('authorId', 'username profile isBanned')
                                .populate('categoryId', 'name slug')
                                .populate('tagsId', 'name slug');
        if (workingCopies) {
            postsQuery.select('+revision').populate('revision.categoryId', 'name slug').populate('revision.tagsId', 'name slug');
        }
        const posts = await postsQuery;
        if (cursorMode) {
            const data = posts.slice(0, size);
            const last = data.at(-1);
            const nextCursor = last && posts.length > size
                ? `${last.createdAt.getTime()}.${last._id}.${filterHash}`
                : null;
            return reply(200, { success: true, data, nextCursor });
        }
        const totalPosts = await Post.countDocuments(queryFilter);
        const hasOtherReviewer = Boolean(reviewMode && user && await this.otherReviewer(user));
        const data = workingCopies && user
            ? posts.map(post => this.workingCopy(post, user, hasOtherReviewer))
            : posts;
        return reply(200, {
            success: true, size, page, totalPosts, totalItems: Math.ceil(totalPosts / size), data
        });
    } catch (error) {
        console.error(error);
        return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async getPostById(params: RouteParams, user?: AuthenticatedUser) {
    const { id } = params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    try {
        const post = await Post.findOne({ _id: id, ...this.readablePosts(user) })
                               .populate('authorId', 'username profile isBanned')
                               .populate('categoryId', 'name slug')
                               .populate('tagsId', 'name slug');
        if (!post) {
            return reply(404, { success: false, message: 'Post not found' });
        }
        return reply(200, { success: true, data: post });
    } catch (error) {
        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    }
  }


  async getPosts(user?: AuthenticatedUser) {
    try {
        const posts = await Post.find(this.readablePosts(user));
        return reply(200, { success: true, data: posts });
    } catch (error) {
        console.error(error);
        return reply(500, { message: 'Server Error' });
    }
  }


  async createPost(body: InputBody, file: UploadedImage | undefined, user: AuthenticatedUser) {
    let session: mongoose.ClientSession | undefined;
    let committed = false;
    let uncertainCommit = false;

    try {
        session = await mongoose.startSession();
        session.startTransaction();
        const { title, content, categoryId, tags = [] } = body;
        const thumbnail = file ? file.path : null;

        if (!title || !thumbnail || !content || !categoryId) {
            await session.abortTransaction();
            return reply(400, { success: false, message: 'Please enter all fields' });
        }

        // Check if category exists
        const category = await Category.findById(categoryId).session(session);
        if (!category) {
            await session.abortTransaction();
            return reply(400, { success: false, message: 'Invalid category ID' });
        }

        const tagIds = [];
        // Ensure tags is an array of strings, remove extraneous characters, and filter out empty strings
        const tagArray = Array.isArray(tags) ? tags : tags.replace(/[\[\]"]/g, '').split(',').map(tag => tag.trim()).filter(tag => tag);

        for (const tagName of tagArray) {
            let tag = await Tag.findOne({ name: tagName }).session(session);
            if (!tag) {
                tag = new Tag({ name: tagName, slug: tagName.toLowerCase().replace(/ /g, '-') });
                await tag.save({ session });
            }
            tagIds.push(tag._id);
        }

        // Create post
        const newPost = new Post({
            title,
            content,
            thumbnail,
            thumbnailPublicId: file?.filename,
            categoryId,
            tagsId: tagIds,
            authorId: user._id,
            status: 'PENDING',
        });
        await newPost.save({ session });
        await syncPostImages(newPost._id, newPost, session);

        await session.commitTransaction();
        committed = true;

        return reply(201, { success: true, data: newPost });
    } catch (error) {
        uncertainCommit = error instanceof mongoose.mongo.MongoError && error.hasErrorLabel('UnknownTransactionCommitResult');
        if (session?.inTransaction()) await session.abortTransaction();

        console.error(error);
        return reply(500, { success: false, message: error.message });
    } finally {
        try {
            await session?.endSession();
        } finally {
            if (uncertainCommit && file) {
                console.warn('Thumbnail cleanup skipped after uncertain transaction commit', file.filename);
            } else if (!committed) {
                await this.removeUnreferencedThumbnail(file);
            }
        }
    }
  }


  async updatePost(params: RouteParams, body: InputBody, file: UploadedImage | undefined, user: AuthenticatedUser) {
    const { id } = params;
    const { title, content, categoryId, tags, thumbnail } = body;
    const post: InputBody = { title, content, categoryId, thumbnail: file?.path ?? thumbnail };

    if (!mongoose.Types.ObjectId.isValid(id)) {
        await this.removeUnreferencedThumbnail(file);
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    let previousImage: UploadedImage | undefined;
    let session: mongoose.ClientSession | undefined;
    let committed = false;
    let uncertainCommit = false;

    try {
        session = await mongoose.startSession();
        session.startTransaction();
        // Check and add new tags if they are not available
        const requestedTags = tags ?? [];
        const tagIds = [];
        // Ensure tags is an array of strings, remove extraneous characters, and filter out empty strings
        const tagArray = Array.isArray(requestedTags) ? requestedTags : requestedTags.replace(/[\[\]"]/g, '').split(',').map(tag => tag.trim()).filter(tag => tag);

        for (const tagName of tagArray) {
            let tag = await Tag.findOne({ name: tagName }).session(session);
            if (!tag) {
                tag = new Tag({ name: tagName, slug: tagName.toLowerCase().replace(/ /g, '-') });
                await tag.save({ session });
            }
            tagIds.push(tag._id);
        }
        if (tags !== undefined) post.tagsId = tagIds;

        const filter = { _id: id, isDeleted: { $ne: true }, ...(user.role === 'USER' ? { authorId: user._id } : {}) };
        const current = await Post.findOne(filter).select('+thumbnailPublicId +revision').session(session);
        if (!current) {
            await session.abortTransaction();
            return reply(404, { success: false, message: 'Post not found' });
        }

        if ((body.editRevisionId !== undefined && body.editRevisionId !== (current.revision?._id.toString() ?? '')) ||
            (body.reviewVersion !== undefined && body.reviewVersion !== this.reviewVersion(current))) {
            await session.abortTransaction();
            return reply(409, { success: false, message: 'The working copy changed. Reload before saving.' });
        }

        if (current.status === 'APPROVED') {
            const source = current.revision ?? current;
            const changed = editorialFields.some(field => post[field] !== undefined &&
                JSON.stringify(post[field]) !== JSON.stringify(source[field])) || Boolean(file);
            if (!changed) {
                await session.commitTransaction();
                committed = true;
                return reply(200, { success: true, data: this.workingCopy(current, user) });
            }
            if (post.thumbnail !== undefined && post.thumbnail !== source.thumbnail && current.revision?.thumbnailPublicId) {
                previousImage = { path: source.thumbnail, filename: current.revision.thumbnailPublicId };
            }
            const revision = {
                _id: new mongoose.Types.ObjectId(),
                title: post.title ?? source.title,
                content: post.content ?? source.content,
                thumbnail: post.thumbnail ?? source.thumbnail,
                thumbnailPublicId: file?.filename ?? (post.thumbnail === undefined || post.thumbnail === source.thumbnail ? source.thumbnailPublicId : undefined),
                categoryId: post.categoryId ?? source.categoryId,
                tagsId: post.tagsId ?? source.tagsId,
                editorId: user._id,
                status: current.revision?.status ?? 'PENDING',
                rejectionReason: current.revision?.rejectionReason,
            };
            const updated = await Post.findOneAndUpdate(filter, {
                $set: { revision, updatedAt: new Date(),
                    ...(!current.revision && { reviewRound: current.reviewRound + 1 }) },
            }, { new: true, runValidators: true, session }).select('+revision');
            if (!updated) throw new Error('Could not save revision');
            await syncPostImages(updated._id, updated, session);
            await session.commitTransaction();
            committed = true;
            return reply(200, { success: true, data: this.workingCopy(updated, user) });
        }

        post.updatedAt = new Date();
        post.submissionVersion = new mongoose.Types.ObjectId().toString();
        const changedThumbnail = post.thumbnail !== undefined && post.thumbnail !== current.thumbnail;
        if (changedThumbnail && current.thumbnailPublicId) {
            previousImage = { path: current.thumbnail, filename: current.thumbnailPublicId };
        }
        if (file) post.thumbnailPublicId = file.filename;
        const update = changedThumbnail && !file
            ? { $set: post, $unset: { thumbnailPublicId: 1 } }
            : { $set: post };
        const updatedPost = await Post.findOneAndUpdate(filter, update, { new: true, runValidators: true }).select('+revision').session(session);
        if (!updatedPost) {
            await session.abortTransaction();
            return reply(404, { success: false, message: 'Post not found' });
        }

        await syncPostImages(updatedPost._id, updatedPost, session);
        await session.commitTransaction();
        committed = true;

        return reply(200, { success: true, data: updatedPost });
    } catch (error) {
        uncertainCommit = error instanceof mongoose.mongo.MongoError && error.hasErrorLabel('UnknownTransactionCommitResult');
        if (session?.inTransaction()) await session.abortTransaction();

        console.error(error);
        return reply(500, { success: false, message: error.message });
    } finally {
        try {
            await session?.endSession();
        } finally {
            if (uncertainCommit && file) {
                console.warn('Thumbnail cleanup skipped after uncertain transaction commit', file.filename);
            } else if (!committed) {
                await this.removeUnreferencedThumbnail(file);
            } else {
                await this.removeUnreferencedThumbnail(previousImage);
            }
        }
    }
  }

  private async removeUnreferencedThumbnail(image?: UploadedImage) {
    if (!image?.filename) return;

    try {
      if (await Media.exists({ publicId: image.filename })) return;
      const referenced = await Post.exists({
        $or: [{ thumbnailPublicId: image.filename }, { thumbnail: image.path },
          { 'revision.thumbnailPublicId': image.filename }, { 'revision.thumbnail': image.path }],
      });
      if (referenced) return;
      const result = await cloudinary.v2.uploader.destroy(image.filename, { invalidate: true });
      if (result.result !== 'ok' && result.result !== 'not found') {
        console.warn('Cloudinary thumbnail cleanup did not succeed', image.filename, result.result);
      }
    } catch (error) {
      console.error('Cloudinary thumbnail cleanup failed', image.filename, error);
    }
  }

  async deletePost(params: RouteParams) {
    const { id } = params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        const post = await Post.findOne({ _id: id, isDeleted: { $ne: true } }).session(session);
        if (!post) {
            await session.abortTransaction();
            return reply(404, { success: false, message: 'Post not found' });
        }

        // Xóa bookmark của người dùng đã bookmark bài viết này
        await User.updateMany(
            { bookmarkedPosts: id },
            { $pull: { bookmarkedPosts: id } },
            { session }
        );

        // Xóa upvote và downvote của người dùng đã upvote hoặc downvote bài viết này
        await User.updateMany(
            { upvotedPosts: id },
            { $pull: { upvotedPosts: id } },
            { session }
        );

        await User.updateMany(
            { downvotedPosts: id },
            { $pull: { downvotedPosts: id } },
            { session }
        );

        // Xóa tất cả các comment thuộc về bài viết này
        await Comment.deleteMany({ postId: id }).session(session);

        // Xóa bài viết
        await Post.findByIdAndDelete(id).session(session);
        await syncPostImages(new mongoose.Types.ObjectId(id), null, session);

        await session.commitTransaction();

        return reply(200, { success: true, message: 'Post deleted' });
    } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();

        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    } finally {
        await session.endSession();
    }
  }


  async deleteMultiplePosts(body: InputBody, user: AuthenticatedUser) {
    const { postIds } = body;

    if (!Array.isArray(postIds) || postIds.length === 0 || postIds.some(id => typeof id !== 'string' || !mongoose.isObjectIdOrHexString(id))) {
        return reply(400, { success: false, message: 'Invalid Post IDs' });
    }

    const session = await mongoose.startSession();
    session.startTransaction();

    try {
        for (const id of new Set(postIds.map((id: string) => id.toLowerCase()))) {
            const post = await Post.findById(id).session(session);
            if (!post) {
                await session.abortTransaction();
                return reply(404, { success: false, message: `Post not found: ${id}` });
            }

            if (user.role === 'USER' && !post.authorId.equals(user._id)) {
                await session.abortTransaction();
                return reply(403, { success: false, message: 'Access denied, only the author, admin, or manager can manage this post' });
            }

            // Xóa bookmark của người dùng đã bookmark bài viết này
            await User.updateMany(
                { bookmarkedPosts: id },
                { $pull: { bookmarkedPosts: id } },
                { session }
            );

            // Xóa upvote và downvote của người dùng đã upvote hoặc downvote bài viết này
            await User.updateMany(
                { upvotedPosts: id },
                { $pull: { upvotedPosts: id } },
                { session }
            );

            await User.updateMany(
                { downvotedPosts: id },
                { $pull: { downvotedPosts: id } },
                { session }
            );

            // Xóa tất cả các comment thuộc về bài viết này
            await Comment.deleteMany({ postId: id }).session(session);

            // Xóa bài viết
            await Post.findByIdAndDelete(id).session(session);
            await syncPostImages(new mongoose.Types.ObjectId(id), null, session);
        }

        await session.commitTransaction();

        return reply(200, { success: true, message: 'Posts deleted' });
    } catch (error) {
        if (session.inTransaction()) await session.abortTransaction();

        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    } finally {
        await session.endSession();
    }
  }

  async getPostComments(params: RouteParams, user?: AuthenticatedUser) {
    const { id } = params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
        return reply(404, { success: false, message: 'Invalid Post ID' });
    }

    try {
        if (!await Post.exists({ _id: id, ...this.readablePosts(user) })) {
            return reply(404, { success: false, message: 'Post not found' });
        }
        const comments = await Comment.find({ postId: id }).populate('authorId', 'username profile isBanned');
        if (!comments) {
            return reply(404, { success: false, message: 'Comments not found' });
        }
        return reply(200, { success: true, data: comments });
    } catch (error) {
        console.error(error);
        return reply(500, { success: false, message: 'Server Error', error: error.message });
    }
  }

// Increase view count
  async increaseViewCount(params: RouteParams) {
    try {
        const postId = params.id;
        const post = await Post.findOneAndUpdate({ _id: postId, ...this.readablePosts() }, { $inc: { views: 1 } }, { new: true });
        if (!post) {
            return reply(404, { success: false, message: "Post not found" });
        }
        return reply(200, { success: true, post });
    } catch (error) {
        return reply(500, { success: false, message: error.message });
    }
  }

// Toggle upvote count
  async toggleUpvoteCount(params: RouteParams, actor: AuthenticatedUser) {
    try {
        const postId = params.id;
        const userId = actor._id; // Assuming user ID is available in user

        const post = await Post.findOne({ _id: postId, ...this.readablePosts() });
        const user = await User.findById(userId);
        if (!post || !user) {
            return reply(404, { success: false, message: "Post or User not found" });
        }

        const hasUpvoted = post.upvotedBy.includes(userId);
        const updatePost = hasUpvoted
            ? { $inc: { upvotesCount: -1 }, $pull: { upvotedBy: userId } }
            : { $inc: { upvotesCount: 1 }, $push: { upvotedBy: userId } };

        const updateUser = hasUpvoted
            ? { $pull: { upvotedPosts: postId } }
            : { $push: { upvotedPosts: postId } };

        const updatedPost = await Post.findOneAndUpdate({ _id: postId, ...publicPostFilter }, updatePost, { new: true });
        if (!updatedPost) return reply(404, { success: false, message: 'Post not found' });
        await User.findByIdAndUpdate(userId, updateUser, { new: true });

        return reply(200, { success: true, post: updatedPost });
    } catch (error) {
        return reply(500, { success: false, message: error.message });
    }
  }

// Toggle downvote count
  async toggleDownvoteCount(params: RouteParams, actor: AuthenticatedUser) {
    try {
        const postId = params.id;
        const userId = actor._id; // Assuming user ID is available in user

        const post = await Post.findOne({ _id: postId, ...this.readablePosts() });
        const user = await User.findById(userId);
        if (!post || !user) {
            return reply(404, { success: false, message: "Post or User not found" });
        }

        const hasDownvoted = post.downvotedBy.includes(userId);
        const updatePost = hasDownvoted
            ? { $inc: { downvotesCount: -1 }, $pull: { downvotedBy: userId } }
            : { $inc: { downvotesCount: 1 }, $push: { downvotedBy: userId } };

        const updateUser = hasDownvoted
            ? { $pull: { downvotedPosts: postId } }
            : { $push: { downvotedPosts: postId } };

        const updatedPost = await Post.findOneAndUpdate({ _id: postId, ...publicPostFilter }, updatePost, { new: true });
        if (!updatedPost) return reply(404, { success: false, message: 'Post not found' });
        await User.findByIdAndUpdate(userId, updateUser, { new: true });

        return reply(200, { success: true, post: updatedPost });
    } catch (error) {
        return reply(500, { success: false, message: error.message });
    }
  }

  async toggleBookmark(params: RouteParams, actor: AuthenticatedUser) {
    try {
        const postId = params.id;
        const userId = actor._id; // Assuming user ID is available in user

        const user = await User.findById(userId);
        if (!user) {
            return reply(404, { success: false, message: "User not found" });
        }

        if (!await Post.exists({ _id: postId, ...this.readablePosts(actor), isHidden: { $ne: true } })) {
            return reply(404, { success: false, message: 'Post not found' });
        }
        const hasBookmarked = user.bookmarkedPosts.some((bookmark) => bookmark.equals(postId));
        const updateUser = hasBookmarked
            ? { $pull: { bookmarkedPosts: postId } }
            : { $push: { bookmarkedPosts: postId } };

        await User.findByIdAndUpdate(userId, updateUser, { new: true });

        return reply(200, { success: true, message: hasBookmarked ? 'Bookmark removed' : 'Bookmark added' });
    } catch (error) {
        return reply(500, { success: false, message: error.message });
    }
  }

  async getPendingPosts(user: AuthenticatedUser) {
    const posts = await Post.find({ isDeleted: { $ne: true }, $or: [{ status: 'PENDING' }, { 'revision.status': 'PENDING' }] })
      .select('+revision');
    const hasOtherReviewer = Boolean(await this.otherReviewer(user));
    return reply(200, { success: true, data: posts.map(post => this.workingCopy(post, user, hasOtherReviewer)) });
  }

  async setEmergencyVisibility({ id }: RouteParams, body: InputBody, user: AuthenticatedUser) {
    if (typeof body.hidden !== 'boolean') {
      return reply(400, { success: false, message: 'A visibility action is required' });
    }
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason || reason.length > 1000) {
      return reply(400, { success: false, message: 'Enter a reason between 1 and 1000 characters' });
    }
    if (!mongoose.isObjectIdOrHexString(id)) return reply(404, { success: false, message: 'Post not found' });

    const active = { _id: id, isDeleted: { $ne: true } };
    const hidden = body.hidden;
    const hasOtherReviewer = Boolean(await this.otherReviewer(user));
    const updated = await Post.findOneAndUpdate({
      ...active,
      status: 'APPROVED',
      isHidden: hidden ? { $ne: true } : true,
    }, [{
      $set: {
        isHidden: hidden,
        moderationHistory: {
          $concatArrays: [
            { $ifNull: ['$moderationHistory', []] },
            [{
              action: hidden ? 'EMERGENCY_HIDDEN' : 'EMERGENCY_RESTORED',
              actorId: user._id,
              actorUsername: { $literal: user.username },
              at: '$$NOW',
              round: { $ifNull: ['$reviewRound', 1] },
              reason: { $literal: reason },
            }],
          ],
        },
      },
    }], { new: true }).select('+revision');

    if (updated) return reply(200, { success: true, data: this.workingCopy(updated, user, hasOtherReviewer) });
    if (await Post.exists(active)) return reply(409, { success: false, message: 'Only published posts can change visibility, and the requested state must differ' });
    return reply(404, { success: false, message: 'Post not found' });
  }

  async getModerationHistory({ id }: RouteParams, user: AuthenticatedUser) {
    if (!mongoose.isObjectIdOrHexString(id)) {
      return reply(404, { success: false, message: 'Post not found' });
    }
    const reviewer = user.role === 'ADMIN' || user.role === 'MANAGER';
    const post = await Post.findOne({
      _id: id, isDeleted: { $ne: true }, ...(reviewer ? {} : { authorId: user._id }),
    }).select('+moderationHistory').select('moderationHistory');
    if (!post) return reply(404, { success: false, message: 'Post not found' });
    return reply(200, { success: true, data: post.moderationHistory ?? [] });
  }

  async resubmitPost({ id }: RouteParams, body: InputBody, user: AuthenticatedUser) {
    if (!mongoose.isObjectIdOrHexString(id)) {
      return reply(404, { success: false, message: 'Post not found' });
    }
    const filter = { _id: id, authorId: user._id, isDeleted: { $ne: true } };
    const revision = await Post.findOne({ ...filter, status: 'APPROVED', 'revision.status': 'REJECTED' }).select('+revision');
    if (revision?.revision) {
      const previousId = revision.revision._id;
      if (typeof body.revisionId !== 'string' || !previousId.equals(body.revisionId)) {
        return reply(409, { success: false, message: 'The revision changed. Refresh before resubmitting.' });
      }
      const nextId = new mongoose.Types.ObjectId();
      const update = this.moderationUpdate('PENDING', 'RESUBMITTED', user, undefined, nextId);
      update[0].$set['revision._id'] = nextId;
      const post = await Post.findOneAndUpdate(
        { ...filter, 'revision._id': previousId, 'revision.status': 'REJECTED' },
        update, { new: true },
      ).select('+revision');
      return post ? reply(200, { success: true, data: this.workingCopy(post, user) })
        : reply(409, { success: false, message: 'The revision changed. Refresh and try again.' });
    }

    const post = await Post.findOneAndUpdate(
      { ...filter, status: 'REJECTED' },
      this.moderationUpdate('PENDING', 'RESUBMITTED', user),
      { new: true },
    );
    if (post) return reply(200, { success: true, data: post });
    if (await Post.exists(filter)) {
      return reply(409, { success: false, message: 'Only rejected posts can be resubmitted' });
    }
    return reply(404, { success: false, message: 'Post not found' });
  }

  private moderationUpdate(status: 'APPROVED' | 'PENDING' | 'REJECTED', action: string, user: AuthenticatedUser, reason?: string, revisionId?: mongoose.Types.ObjectId) {
    const currentRound = { $ifNull: ['$reviewRound', 1] };
    const round = action === 'RESUBMITTED' ? { $add: [currentRound, 1] } : currentRound;
    const publishedRevision = revisionId && status === 'APPROVED';
    const stateKey = revisionId && !publishedRevision ? 'revision.status' : 'status';
    const reasonKey = revisionId && !publishedRevision ? 'revision.rejectionReason' : 'rejectionReason';
    const promotion = publishedRevision ? Object.fromEntries(editorialFields.map(field => [
      field, { $ifNull: ['$revision.' + field, '$$REMOVE'] },
    ])) : {};
    return [{
      $set: {
        ...promotion,
        ...(publishedRevision && { revision: '$$REMOVE' }),
        [stateKey]: status,
        updatedAt: '$$NOW',
        ...(!revisionId && status === 'PENDING' && { submissionVersion: new mongoose.Types.ObjectId().toString() }),
        ...(!revisionId && status === 'APPROVED' && { publishedAt: { $ifNull: ['$publishedAt', '$$NOW'] } }),
        reviewRound: round,
        [reasonKey]: status === 'REJECTED' && reason !== undefined ? { $literal: reason } : '$$REMOVE',
        moderationHistory: {
          $concatArrays: [
            { $ifNull: ['$moderationHistory', []] },
            [{ action, actorId: user._id, actorUsername: { $literal: user.username }, at: '$$NOW', round,
              ...(revisionId && { revisionId }),
              ...(reason === undefined ? {} : { reason: { $literal: reason } }) }],
          ],
        },
      },
    }];
  }

  async approvePost(params: RouteParams, body: InputBody, user: AuthenticatedUser) {
    return this.updatePostStatus(params, { ...body, status: 'APPROVED' }, user, false);
  }

  async rejectPost(params: RouteParams, body: InputBody, user: AuthenticatedUser) {
    return this.updatePostStatus(params, { ...body, status: 'REJECTED' }, user, false);
  }

  async getDashBoardMetrics() {
    const active = { isDeleted: { $ne: true } };
    const [totalUsers, totalPosts, totalPendingPosts] = await Promise.all([
      User.countDocuments(),
      Post.countDocuments(active),
      Post.countDocuments({ ...active, $or: [{ status: 'PENDING' }, { 'revision.status': 'PENDING' }] }),
    ]);
    return reply(200, { success: true, totalUsers, totalPosts, totalPendingPosts });
  }

  async updatePostStatus(params: RouteParams, body: InputBody, user: AuthenticatedUser, includeMessage = true) {
    const { id } = params;
    const { status } = body;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return reply(404, { success: false, message: 'Invalid Post ID' });
    }
    if (!['APPROVED', 'PENDING', 'REJECTED'].includes(status)) {
      return reply(400, { success: false, message: 'A valid status is required' });
    }
    if (status === 'REJECTED' && !reason) {
      return reply(400, { success: false, message: 'Rejection reason is required' });
    }

    const active = { _id: id, isDeleted: { $ne: true } };
    const current = await Post.findOne(active).select('+revision +thumbnailPublicId');
    if (!current) return reply(404, { success: false, message: 'Post not found' });
    const revision = current.revision;
    if (revision ? (typeof body.revisionId !== "string" || !revision._id.equals(body.revisionId)) : body.revisionId !== undefined) {
      return reply(409, { success: false, message: 'The review copy changed. Refresh before reviewing.' });
    }
    if ((body.reviewVersion !== undefined && body.reviewVersion !== this.reviewVersion(current)) ||
        (!revision && status !== 'PENDING' && (current.status !== 'PENDING' || !body.reviewVersion))) {
      return reply(409, { success: false, message: 'The review copy changed. Refresh before reviewing.' });
    }
    if (current.status === 'APPROVED' && !revision) {
      return reply(409, { success: false, message: 'There is no revision to review' });
    }
    if (revision && revision.status !== 'PENDING') {
      return reply(409, { success: false, message: 'The author must resubmit this revision for review' });
    }
    if (revision && status === 'PENDING') {
      return reply(409, { success: false, message: 'The revision is already pending review' });
    }
    const selfApproval = status === 'APPROVED' && (revision?.editorId ?? current.authorId).equals(user._id);
    if (selfApproval && await this.otherReviewer(user)) {
      return reply(403, { success: false, message: 'Another reviewer must approve this submission' });
    }
    if (selfApproval && !reason) {
      return reply(400, { success: false, message: 'A reason is required for single-reviewer approval' });
    }

    const action = selfApproval ? 'SELF_APPROVED' : status === 'PENDING' ? 'RETURNED_TO_REVIEW' : status;
    const update = this.moderationUpdate(status, action, user,
      status === 'REJECTED' || selfApproval ? reason : undefined, revision?._id);
    const data = await mongoose.connection.transaction(async session => {
      const moderated = await Post.findOneAndUpdate({
      ...active, status: current.status,
      submissionVersion: current.submissionVersion ?? { $exists: false },
      updatedAt: current.$isDefault('updatedAt') ? { $exists: false } : current.updatedAt,
      ...(revision ? { 'revision._id': revision._id, 'revision.status': revision.status } : { revision: { $exists: false } }),
      }, update, { new: true, session }).select('+revision');
      if (moderated && revision && status === 'APPROVED') await syncPostImages(moderated._id, moderated, session);
      return moderated;
    });
    if (!data) return reply(409, { success: false, message: 'The review copy changed. Refresh before reviewing.' });
    if (revision && status === 'APPROVED' && current.thumbnailPublicId && revision.thumbnailPublicId !== current.thumbnailPublicId) {
      await this.removeUnreferencedThumbnail({ path: current.thumbnail, filename: current.thumbnailPublicId });
    }

    return reply(200, {
      success: true,
      data: this.workingCopy(data, user),
      ...(includeMessage ? { message: `Post status updated to ${status}` } : {}),
      ...(status === 'REJECTED' ? { reason } : {}),
    });
  }
}
