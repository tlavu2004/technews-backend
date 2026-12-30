import { Injectable } from '@nestjs/common';
import type { InputBody, RouteParams } from '../../../common/http.js';
import { deleteTaxonomy, listTaxonomy, saveTaxonomy } from '../../taxonomy/management.js';

@Injectable()
export class CategoriesService {
  getCategories(management = false) {
    return listTaxonomy('category', management);
  }

  createCategory(body: InputBody) {
    return saveTaxonomy('category', body);
  }

  updateCategory(params: RouteParams, body: InputBody) {
    return saveTaxonomy('category', body, params.id);
  }

  deleteCategory(params: RouteParams) {
    return deleteTaxonomy('category', params.id);
  }
}
