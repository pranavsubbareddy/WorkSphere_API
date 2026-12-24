const express = require('express');
const controller = require('../controllers/organization.controller');
const { authenticate } = require('../middleware/auth.middleware');
const { requirePermission } = require('../middleware/permission.middleware');
const { validate } = require('../middleware/validate.middleware');
const {
  createOrganizationValidator,
  updateOrganizationValidator,
  listOrganizationsValidator,
  settingsValidator,
  idParam,
} = require('../validators/organization.validator');

const router = express.Router();

router.use(authenticate);

router.post('/', requirePermission('organization:create'), validate(createOrganizationValidator), controller.createOrganization);
router.get('/', requirePermission('organization:read'), validate(listOrganizationsValidator), controller.listOrganizations);
router.get('/:id', requirePermission('organization:read'), validate([idParam]), controller.getOrganization);
router.patch('/:id', requirePermission('organization:update'), validate(updateOrganizationValidator), controller.updateOrganization);
router.delete('/:id', requirePermission('organization:delete'), validate([idParam]), controller.deleteOrganization);
router.get('/:id/settings', requirePermission('organization:settings'), validate([idParam]), controller.getSettings);
router.patch('/:id/settings', requirePermission('organization:settings'), validate(settingsValidator), controller.updateSettings);

module.exports = router;
