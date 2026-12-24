const crypto = require('crypto');

function buildSlug(name) {
  return (
    String(name || 'organization')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'organization'
  );
}

async function generateUniqueSlug(Organization, name) {
  const base = buildSlug(name);
  let slug = base;
  // eslint-disable-next-line no-await-in-loop
  while (await Organization.exists({ slug })) {
    slug = `${base}-${crypto.randomBytes(3).toString('hex')}`;
  }
  return slug;
}

module.exports = { buildSlug, generateUniqueSlug };
