function requiredString(value, field) {
  if (typeof value !== 'string' || !value.trim()) {
    return `${field} is required and must be a non-empty string`;
  }
  return null;
}

function optionalString(value, field) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return `${field} must be a string`;
  return null;
}

function requiredNumber(value, field) {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    return `${field} is required and must be a number`;
  }
  return null;
}

function optionalNumber(value, field) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' || Number.isNaN(value)) return `${field} must be a number`;
  return null;
}

function optionalBoolean(value, field) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'boolean') return `${field} must be a boolean`;
  return null;
}

function optionalObject(value, field) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'object' || Array.isArray(value)) return `${field} must be an object`;
  return null;
}

function validate(schema, payload = {}) {
  const errors = [];
  Object.entries(schema || {}).forEach(([field, rule]) => {
    const error = rule(payload[field]);
    if (error) errors.push(error);
  });
  return errors;
}

module.exports = {
  requiredString,
  optionalString,
  requiredNumber,
  optionalNumber,
  optionalBoolean,
  optionalObject,
  validate,
};
