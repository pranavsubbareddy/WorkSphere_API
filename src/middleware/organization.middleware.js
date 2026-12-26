const mongoose = require('mongoose');
const ApiError = require('../utils/ApiError');
const Organization = require('../models/Organization');
const { ROLES, ORGANIZATION_STATUS } = require('../config/constants');

function isSuperAdmin(req) {
  return Boolean(req.user && req.user.role === ROLES.SUPER_ADMIN);
}

function requestedOrganizationId(req) {
  const candidate =
    req.headers['x-organization-id'] ||
    req.query.organizationId ||
    (req.body && req.body.organizationId) ||
    null;
  if (!candidate) return null;
  if (!mongoose.Types.ObjectId.isValid(candidate)) {
    throw ApiError.badRequest('Invalid organizationId');
  }
  return String(candidate);
}

/**
 * Resolves the organization the request operates on and enforces isolation.
 * - Non-super-admin users are always bound to their own organization.
 * - Super admins may target any organization via x-organization-id header or
 *   organizationId query/body parameter, or omit it to operate globally.
 */
async function resolveOrganization(req, res, next) {
  try {
    if (!req.user) return next(ApiError.unauthorized('Authentication required'));

    const requested = requestedOrganizationId(req);
    const ownOrganization = req.user.organization ? String(req.user.organization) : null;

    let targetOrganizationId;
    if (isSuperAdmin(req)) {
      targetOrganizationId = requested || ownOrganization || null;
    } else {
      if (!ownOrganization) return next(ApiError.forbidden('User is not attached to an organization', 'ORGANIZATION_REQUIRED'));

      if (requested && requested !== ownOrganization) {
        return next(ApiError.forbidden('Cross-organization access is not allowed'));
      }
      targetOrganizationId = ownOrganization;
    }

    if (targetOrganizationId) {
      const organization = await Organization.findOne({ _id: targetOrganizationId, isDeleted: false });
      if (!organization) return next(ApiError.notFound('Organization not found'));
      if (organization.status !== ORGANIZATION_STATUS.ACTIVE && !isSuperAdmin(req)) {
        return next(ApiError.forbidden('Organization is not active', 'ACCOUNT_INACTIVE'));
      }
      req.organization = organization;
      req.organizationId = String(organization._id);
    } else {
      req.organization = null;
      req.organizationId = null;
    }

    // Non-super-admin users must pass the organizationId filter if one was requested
    // in the query; normalize it to the resolved organization.
    if (req.query && !isSuperAdmin(req) && req.query.organizationId) {
      req.query.organizationId = ownOrganization;
    }

    return next();
  } catch (error) {
    return next(error);
  }
}

function requireOrganization(req, res, next) {
  if (!req.organizationId) {
    return next(ApiError.badRequest('organizationId is required (send x-organization-id header or organizationId query parameter)', [], 'ORGANIZATION_REQUIRED'));
  }
  return next();
}

/**
 * Returns the Mongo filter that restricts a query to the request's organization.
 * A super admin operating without an organization gets an empty filter (global scope).
 */
function orgScope(req, extra = {}) {
  if (req.organizationId) return { organization: req.organizationId, ...extra };
  return { ...extra };
}

function assertSameOrganization(req, resource, resourceName = 'Resource') {
  if (!resource) throw ApiError.notFound(`${resourceName} not found`);
  const resourceOrgId = resource.organization && resource.organization._id
    ? String(resource.organization._id)
    : resource.organization
      ? String(resource.organization)
      : null;
  if (!isSuperAdmin(req) && resourceOrgId !== req.organizationId) {
    throw ApiError.notFound(`${resourceName} not found`);
  }
  if (isSuperAdmin(req) && req.organizationId && resourceOrgId !== req.organizationId) {
    throw ApiError.notFound(`${resourceName} not found`);
  }
  return resource;
}

module.exports = {
  resolveOrganization,
  requireOrganization,
  orgScope,
  assertSameOrganization,
  isSuperAdmin,
};
