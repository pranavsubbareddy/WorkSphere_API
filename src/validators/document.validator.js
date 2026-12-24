const { body, query, param } = require('express-validator');
const { DOCUMENT_CATEGORIES, DOCUMENT_VISIBILITY } = require('../config/constants');

const idParam = param('id').isMongoId().withMessage('Invalid document id');

const listDocumentsValidator = [
  query('page').optional().isInt({ min: 1 }).toInt(),
  query('limit').optional().isInt({ min: 1, max: 100 }).toInt(),
  query('project').optional({ values: 'falsy' }).isMongoId(),
  query('task').optional({ values: 'falsy' }).isMongoId(),
  query('category').optional({ values: 'falsy' }).isIn(DOCUMENT_CATEGORIES),
  query('visibility').optional({ values: 'falsy' }).isIn(DOCUMENT_VISIBILITY),
  query('search').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 }),
  query('uploadedBy').optional({ values: 'falsy' }).isMongoId(),
  query('organizationId').optional({ values: 'falsy' }).isMongoId(),
];

const uploadDocumentValidator = [
  body('title').optional({ values: 'falsy' }).isString().trim().isLength({ max: 200 }),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 2000 }),
  body('category').optional({ values: 'falsy' }).isIn(DOCUMENT_CATEGORIES),
  body('visibility').optional({ values: 'falsy' }).isIn(DOCUMENT_VISIBILITY),
  body('project').optional({ nullable: true, values: 'falsy' }).isMongoId(),
  body('task').optional({ nullable: true, values: 'falsy' }).isMongoId(),
];

const updateDocumentValidator = [
  idParam,
  body('title').optional().isString().trim().isLength({ min: 1, max: 200 }),
  body('description').optional({ values: 'falsy' }).isString().trim().isLength({ max: 2000 }),
  body('category').optional().isIn(DOCUMENT_CATEGORIES),
  body('visibility').optional().isIn(DOCUMENT_VISIBILITY),
  body('status').optional().isIn(['active', 'archived']),
  body('project').optional({ nullable: true, values: 'falsy' }).isMongoId(),
];

module.exports = { idParam, listDocumentsValidator, uploadDocumentValidator, updateDocumentValidator };
