import { Injectable } from '@nestjs/common';
import { reply, InputBody, RouteParams } from '../../../common/http.js';
import Tag from "../models/tag.model.js";

@Injectable()
export class TagsService {
  async getTags() {
    try {
      const tags = await Tag.find({});
      return reply(200, { success: true, data: tags });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async createTag(body: InputBody) {
    const { name, slug, isActive } = body;

    if (!name || !slug) {
      return reply(400, { success: false, message: 'Please enter all fields' });
    }

    try {
      const newTag = new Tag({ name, slug, isActive });
      await newTag.save();
      return reply(201, { success: true, data: newTag });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async updateTag(params: RouteParams, body: InputBody) {
    const { id } = params;
    const { name, slug, isActive } = body;

    try {
      const updatedTag = await Tag.findByIdAndUpdate(id, { name, slug, isActive }, { new: true });
      return reply(200, { success: true, data: updatedTag });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async deleteTag(params: RouteParams) {
    const { id } = params;

    try {
      await Tag.findByIdAndDelete(id);
      return reply(200, { success: true, message: 'Tag deleted' });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }
}
