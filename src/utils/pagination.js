const { MAX_PAGE_SIZE } = require('../config/constants');

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parsePagination(query = {}, options = {}) {
  const defaultLimit = options.defaultLimit || 10;
  const maxLimit = options.maxLimit || MAX_PAGE_SIZE;

  let page = parseInt(query.page, 10);
  if (Number.isNaN(page) || page < 1) page = 1;

  let limit = parseInt(query.limit, 10);
  if (Number.isNaN(limit) || limit < 1) limit = defaultLimit;
  if (limit > maxLimit) limit = maxLimit;

  const skip = (page - 1) * limit;

  const sortField = query.sortBy || options.defaultSortBy || 'createdAt';
  let sortOrder = String(query.sortOrder || options.defaultSortOrder || 'desc').toLowerCase();
  if (!['asc', 'desc'].includes(sortOrder)) sortOrder = 'desc';
  const sort = { [sortField]: sortOrder === 'asc' ? 1 : -1 };

  return { page, limit, skip, sort, sortField, sortOrder };
}

function paginationMeta(total, page, limit) {
  const totalPages = limit > 0 ? Math.ceil(total / limit) : 0;
  return {
    total,
    page,
    limit,
    totalPages,
    hasNextPage: page < totalPages,
    hasPreviousPage: page > 1,
  };
}

function pickFields(source = {}, allowed = []) {
  const result = {};
  for (const key of allowed) {
    if (source[key] !== undefined) result[key] = source[key];
  }
  return result;
}

function normalizeSort(sort = {}, allowedFields = [], defaultSort = { createdAt: -1 }) {
  const normalized = {};
  for (const [field, direction] of Object.entries(sort)) {
    if (allowedFields.length === 0 || allowedFields.includes(field)) {
      normalized[field] = Number(direction) === 1 || direction === 'asc' ? 1 : -1;
    }
  }
  return Object.keys(normalized).length ? normalized : defaultSort;
}

function parseDateRange(query = {}) {
  const startDate = query.startDate || query.from || null;
  const endDate = query.endDate || query.to || null;
  return { startDate, endDate };
}

module.exports = {
  escapeRegex,
  parsePagination,
  paginationMeta,
  pickFields,
  normalizeSort,
  parseDateRange,
};
