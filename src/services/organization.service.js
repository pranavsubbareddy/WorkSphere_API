const crypto = require('crypto');
const Organization = require('../models/Organization');
const User = require('../models/User');
const RefreshToken = require('../models/RefreshToken');
const ApiError = require('../utils/ApiError');
const { parsePagination, paginationMeta, escapeRegex, normalizeSort } = require('../utils/pagination');
const { SORTABLE_FIELDS, ORGANIZATION_STATUS, USER_STATUS, ENTITY_TYPES } = require('../config/constants');
const { isSuperAdmin } = require('../utils/accessControl');
const { buildSlug } = require('../utils/slugUtils');
const { logAudit, logActivity } = require('./auditLog.service');
const { runInTransaction } = require('../config/database');

function deepMerge(target = {}, source = {}) {
  const output = { ...target };
  for (const [key, value] of Object.entries(source)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
      output[key] = deepMerge(output[key] && typeof output[key] === 'object' ? output[key] : {}, value);
    } else if (value !== undefined) {
      output[key] = value;
    }
  }
  return output;
}

async function resolveOrganizationForAccess(ctx, id) {
  const organization = await Organization.findOne({ _id: id, isDeleted: false });
  if (!organization) throw ApiError.notFound('Organization not found');
  if (!isSuperAdmin(ctx.user) && String(organization._id) !== String(ctx.user.organization)) {
    throw ApiError.notFound('Organization not found');
  }
  return organization;
}

async function createOrganization(ctx, payload = {}) {
  let slug = payload.slug ? String(payload.slug).toLowerCase() : buildSlug(payload.name);
  if (await Organization.exists({ slug })) {
    if (payload.slug) throw ApiError.conflict('Organization slug already exists', [{ field: 'slug', message: 'Organization slug already exists' }]);
    slug = `${slug}-${crypto.randomBytes(3).toString('hex')}`;
  }

  const organization = await Organization.create({
    name: payload.name,
    slug,
    email: payload.email || '',
    phone: payload.phone || '',
    address: payload.address || '',
    city: payload.city || '',
    state: payload.state || '',
    country: payload.country || '',
    postalCode: payload.postalCode || '',
    website: payload.website || '',
    logoUrl: payload.logoUrl || '',
    industry: payload.industry || '',
    status: payload.status || ORGANIZATION_STATUS.ACTIVE,
    settings: payload.settings || {},
    createdBy: ctx.user ? ctx.user._id : null,
  });

  await logAudit({ ...ctx, organizationId: String(organization._id) }, {
    action: 'organization.create',
    resource: ENTITY_TYPES.ORGANIZATION,
    resourceId: organization._id,
    message: `Organization "${organization.name}" created`,
  });
  await logActivity({ ...ctx, organizationId: String(organization._id) }, {
    action: 'created',
    entityType: ENTITY_TYPES.ORGANIZATION,
    entityId: organization._id,
    description: `Organization ${organization.name} created`,
  });

  return organization;
}

async function listOrganizations(ctx, query = {}) {
  const filter = { isDeleted: false };
  if (!isSuperAdmin(ctx.user)) {
    filter._id = ctx.user.organization;
  }

  if (query.status) filter.status = query.status;
  if (query.search) {
    const regex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ name: regex }, { slug: regex }, { email: regex }, { industry: regex }];
  }

  const { page, limit, skip, sortField, sortOrder } = parsePagination(query, {
    defaultSortBy: 'createdAt',
    defaultSortOrder: 'desc',
  });
  const sort = normalizeSort({ [sortField]: sortOrder }, SORTABLE_FIELDS.organizations, { createdAt: -1 });

  const [items, total] = await Promise.all([
    Organization.find(filter).sort(sort).skip(skip).limit(limit).lean(),
    Organization.countDocuments(filter),
  ]);
  return { items, meta: paginationMeta(total, page, limit) };
}

async function getOrganization(ctx, id) {
  const organization = await resolveOrganizationForAccess(ctx, id);
  const [userCount, departmentCount, projectCount] = await Promise.all([
    User.countDocuments({ organization: organization._id, isDeleted: false }),
    require('../models/Department').countDocuments({ organization: organization._id, isDeleted: false }),
    require('../models/Project').countDocuments({ organization: organization._id, isDeleted: false }),
  ]);
  const object = organization.toObject();
  object.stats = { users: userCount, departments: departmentCount, projects: projectCount };
  return object;
}

async function updateOrganization(ctx, id, payload = {}) {
  const organization = await resolveOrganizationForAccess(ctx, id);
  const before = organization.toObject();

  const allowedFields = [
    'name', 'email', 'phone', 'address', 'city', 'state', 'country', 'postalCode',
    'website', 'logoUrl', 'industry', 'status',
  ];
  for (const field of allowedFields) {
    if (payload[field] !== undefined) organization[field] = payload[field];
  }

  if (payload.slug && payload.slug !== organization.slug) {
    if (!isSuperAdmin(ctx.user)) throw ApiError.forbidden('Only a super admin can change the organization slug');
    const slug = String(payload.slug).toLowerCase();
    if (await Organization.exists({ slug, _id: { $ne: organization._id } })) {
      throw ApiError.conflict('Organization slug already exists', [{ field: 'slug', message: 'Organization slug already exists' }]);
    }
    organization.slug = slug;
  }

  if (payload.settings) {
    organization.settings = deepMerge(before.settings || {}, payload.settings);
    validateSettings(organization.settings);
    organization.markModified('settings');
  }

  await organization.save();

  await logAudit({ ...ctx, organizationId: String(organization._id) }, {
    action: 'organization.update',
    resource: ENTITY_TYPES.ORGANIZATION,
    resourceId: organization._id,
    changes: { before, after: organization.toObject() },
    message: `Organization "${organization.name}" updated`,
  });

  return organization;
}

function validateSettings(settings = {}) {
  const workingDays = settings.workingDays || [];
  if (Array.isArray(workingDays) && workingDays.length === 0) {
    throw ApiError.badRequest('workingDays must contain at least one day');
  }
  const start = settings.workingHours && settings.workingHours.start;
  const end = settings.workingHours && settings.workingHours.end;
  if (start && end && start >= end) {
    throw ApiError.badRequest('workingHours.end must be after workingHours.start');
  }
}

async function deleteOrganization(ctx, id) {
  const organization = await resolveOrganizationForAccess(ctx, id);

  await runInTransaction(async (session) => {
    const options = session ? { session } : {};
    organization.isDeleted = true;
    organization.deletedAt = new Date();
    organization.status = ORGANIZATION_STATUS.INACTIVE;
    await organization.save(options);

    await User.updateMany(
      { organization: organization._id },
      { $set: { status: USER_STATUS.SUSPENDED, isDeleted: true, deletedAt: new Date() } },
      options
    );
    await RefreshToken.updateMany(
      { organization: organization._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      options
    );
  });

  await logAudit({ ...ctx, organizationId: String(organization._id) }, {
    action: 'organization.delete',
    resource: ENTITY_TYPES.ORGANIZATION,
    resourceId: organization._id,
    message: `Organization "${organization.name}" deleted`,
  });

  return { id: String(organization._id), deleted: true };
}

async function getSettings(ctx, id) {
  const organization = await resolveOrganizationForAccess(ctx, id);
  return { organizationId: String(organization._id), settings: organization.settings };
}

async function updateSettings(ctx, id, settings = {}) {
  const organization = await resolveOrganizationForAccess(ctx, id);
  const before = JSON.parse(JSON.stringify(organization.settings || {}));
  const merged = deepMerge(before, settings);
  validateSettings(merged);

  organization.settings = merged;
  organization.markModified('settings');
  await organization.save();

  await logAudit({ ...ctx, organizationId: String(organization._id) }, {
    action: 'organization.settings.update',
    resource: ENTITY_TYPES.ORGANIZATION,
    resourceId: organization._id,
    changes: { before, after: merged },
    message: 'Organization settings updated',
  });

  return { organizationId: String(organization._id), settings: organization.settings };
}

module.exports = {
  createOrganization,
  listOrganizations,
  getOrganization,
  updateOrganization,
  deleteOrganization,
  getSettings,
  updateSettings,
  buildSlug,
};
