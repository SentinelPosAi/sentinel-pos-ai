const { v4: uuid } = require('uuid');
const { db, save } = require('../../data/store');

function ensureId(data) {
  return data.id || uuid();
}

function clone(item) {
  return item ? JSON.parse(JSON.stringify(item)) : item;
}

module.exports = {
  db,
  save,
  ensureId,
  clone,
};
