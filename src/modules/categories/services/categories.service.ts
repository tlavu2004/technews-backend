import { Injectable } from '@nestjs/common';
import { reply, InputBody, RouteParams } from '../../../common/http.js';
import Category from "../models/category.model.js";

@Injectable()
export class CategoriesService {
  async getCategories() {
    try {
      const categories = await Category.find({});
      return reply(200, { success: true, data: categories });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async createCategory(body: InputBody) {
    const { name, slug, isActive } = body;

    if (!name || !slug) {
      return reply(400, { success: false, message: 'Please enter all fields' });
    }

    try {
      const newCategory = new Category({ name, slug, isActive });
      await newCategory.save();
      return reply(201, { success: true, data: newCategory });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async updateCategory(params: RouteParams, body: InputBody) {
    const { id } = params;
    const { name, slug, isActive } = body;

    try {
      const updatedCategory = await Category.findByIdAndUpdate(id, { name, slug, isActive }, { new: true });
      return reply(200, { success: true, data: updatedCategory });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }

  async deleteCategory(params: RouteParams) {
    const { id } = params;

    try {
      await Category.findByIdAndDelete(id);
      return reply(200, { success: true, message: 'Category deleted' });
    } catch (error) {
      console.error(error);
      return reply(500, { success: false, message: 'Server Error' });
    }
  }
}
