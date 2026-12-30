import { Injectable } from '@nestjs/common';
import type { InputBody, RouteParams } from '../../../common/http.js';
import { deleteTaxonomy, listTaxonomy, saveTaxonomy } from '../../taxonomy/management.js';

@Injectable()
export class TagsService {
  getTags(management = false) {
    return listTaxonomy('tag', management);
  }

  createTag(body: InputBody) {
    return saveTaxonomy('tag', body);
  }

  updateTag(params: RouteParams, body: InputBody) {
    return saveTaxonomy('tag', body, params.id);
  }

  deleteTag(params: RouteParams) {
    return deleteTaxonomy('tag', params.id);
  }
}
