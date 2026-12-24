const asyncHandler = require('../utils/asyncHandler');
const ApiResponse = require('../utils/ApiResponse');
const { buildContext } = require('../utils/requestContext');
const organizationService = require('../services/organization.service');

const createOrganization = asyncHandler(async (req, res) => {
  const organization = await organizationService.createOrganization(buildContext(req), req.body);
  return ApiResponse.created(res, organization, 'Organization created successfully');
});

const listOrganizations = asyncHandler(async (req, res) => {
  const result = await organizationService.listOrganizations(buildContext(req), req.query);
  return ApiResponse.ok(res, result.items, 'Organizations fetched successfully', result.meta);
});

const getOrganization = asyncHandler(async (req, res) => {
  const organization = await organizationService.getOrganization(buildContext(req), req.params.id);
  return ApiResponse.ok(res, organization, 'Organization fetched successfully');
});

const updateOrganization = asyncHandler(async (req, res) => {
  const organization = await organizationService.updateOrganization(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, organization, 'Organization updated successfully');
});

const deleteOrganization = asyncHandler(async (req, res) => {
  const result = await organizationService.deleteOrganization(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Organization deleted successfully');
});

const getSettings = asyncHandler(async (req, res) => {
  const result = await organizationService.getSettings(buildContext(req), req.params.id);
  return ApiResponse.ok(res, result, 'Organization settings fetched successfully');
});

const updateSettings = asyncHandler(async (req, res) => {
  const result = await organizationService.updateSettings(buildContext(req), req.params.id, req.body);
  return ApiResponse.ok(res, result, 'Organization settings updated successfully');
});

module.exports = {
  createOrganization,
  listOrganizations,
  getOrganization,
  updateOrganization,
  deleteOrganization,
  getSettings,
  updateSettings,
};
