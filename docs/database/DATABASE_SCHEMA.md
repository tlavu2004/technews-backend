# TechNews database design

TechNews uses MongoDB to store users, posts, comments, categories, tags, and notifications. This page records the original database design and implementation notes. For the active field definitions and indexes, see the [feature modules and their Mongoose models](../../src/modules) and [migration files](../../migrations).

## Collections

### Accounts

Stores user credentials, roles, account status, profile details, bookmarks, and votes. The application uses the `users` collection for user records.

```json
{
  "_id": "ObjectId",
  "username": "String",
  "email": "String",
  "passwordHash": "String",
  "role": "String",
  "status": "String",
  "createdAt": "Date",
  "updatedAt": "Date",
  "lastLogin": "Date",
  "bookmarkedPosts": ["ObjectId"],
  "upvotedPosts": ["ObjectId"],
  "downvotedPosts": ["ObjectId"],
  "profile": {
    "name": "String",
    "avatar": "String",
    "bio": "String"
  },
  "isBanned": "Boolean"
}
```

### Posts

Stores articles submitted by users and reviewed by moderators.

```json
{
  "_id": "ObjectId",
  "title": "String",
  "thumbnail": "String",
  "content": "String",
  "authorId": "ObjectId",
  "categoryId": "ObjectId",
  "tagsId": ["ObjectId"],
  "createdAt": "Date",
  "updatedAt": "Date",
  "upvotesCount": "Number",
  "downvotesCount": "Number",
  "commentsId": ["ObjectId"],
  "totalCommentsCount": "Number",
  "bookmarkedByAccountId": ["ObjectId"],
  "status": "String",
  "isDeleted": "Boolean"
}
```

### Comments

Stores comments on posts. The original design also includes nested replies and vote counts.

```json
{
  "_id": "ObjectId",
  "postId": "ObjectId",
  "authorId": "ObjectId",
  "content": "String",
  "createdAt": "Date",
  "updatedAt": "Date",
  "childCommentsId": ["ObjectId"],
  "descendantCommentsCount": "Number",
  "isDeleted": "Boolean",
  "upvotesCount": "Number",
  "downvotesCount": "Number"
}
```

### Tags

Groups posts by topic. Each tag has a URL-friendly slug and an active flag.

```json
{
  "_id": "ObjectId",
  "name": "String",
  "slug": "String",
  "isActive": "Boolean"
}
```

### Categories

Groups posts by category. Each category has a URL-friendly slug and an active flag.

```json
{
  "_id": "ObjectId",
  "name": "String",
  "slug": "String",
  "isActive": "Boolean"
}
```

### Notifications

The original design describes notifications for new comments, upvotes on posts or comments, and post approval or rejection.

```json
{
  "_id": "ObjectId",
  "userId": "ObjectId",
  "message": "String",
  "type": "String",
  "referenceId": "ObjectId",
  "isRead": "Boolean",
  "createdAt": "Date"
}
```

## Relationships

| Relationship | Reference |
| --- | --- |
| User to posts | Each post has one author linked by `authorId`. A user can write multiple posts and track bookmarks, upvotes, and downvotes in the corresponding post ID arrays. |
| Post to comments | Each comment links to one post through `postId` and one author through `authorId`. The original design also lists `commentsId` on posts and `childCommentsId` for nested replies. |
| Category to posts | Each post links to one category through `categoryId`. |
| Post to tags | A post can link to multiple tags through `tagsId`. |
| User to notifications | Each notification links to one recipient through `userId`. A user can receive multiple notifications, and `isRead` tracks their read state. |

## Indexes in the original design

- Users by email and username.
- Posts by status, tag, and category.
- Comments by post ID.
- A compound post index on category and descending creation date for category feeds.

## Local setup

See the [migration guide](../migrations/NESTJS_BACKEND.md#local-setup) for Docker MongoDB, backend startup, and sample data.

### Seed migration rollback

Rollback drops the seeded `comments`, `posts`, `tags`, `categories`, and `users` collections. The legacy `accounts` collection and its records are retained. Only run the rollback on a disposable development database, since it removes all records in the seeded collections.

```powershell
npm run build:tooling
npx migrate-mongo down -f dist/tooling/migrate-mongo-config.cjs
```

## Original implementation notes

- The seed design specifies two users per role, with lowercase usernames and numeric suffixes such as `user00` and `admin00`. Roles are uppercase. Seed passwords follow a role-based convention and are stored as bcrypt hashes.
- For nested replies, use breadth-first search to count descendants. Store the result as `descendantCommentsCount` and refresh it when replies are added or removed.
- Keep `totalCommentsCount` on posts consistent with direct comments and nested replies as comments change.
- Maintain references across collections during CRUD operations. When deleting a post, remove related comments and update dependent records. Notify affected users when a post changes moderation status.
- Use `isDeleted` for soft deletion if historical post or comment records must be retained. Update derived counts when the flag changes.
- Send notifications for interactions such as comments and upvotes. Update `isRead` when the recipient reads a notification.
- The original role examples give administrators access to moderation, deletion, and notifications. Managers can moderate and manage posts. Users can write posts, comment, and vote. Apply role and ownership rules consistently across CRUD operations.
- Consider caching or storing counts if repeatedly computing comment totals becomes expensive.
