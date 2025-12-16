const express = require('express');
const path = require('path');
const fs = require('fs-extra');
const { requireAuth, requireRole } = require('../middleware/auth');

const router = express.Router();
const dataRoot = path.join(__dirname, '..', '..', 'data');

function isKeyAllowedForEvent(key, event) {
  if (!event) return false;
  const stills = event.stillFrameStorageKeys || [];
  return [event.clipStorageKey, event.thumbnailStorageKey, ...(stills || [])].includes(key);
}

router.get('/local', requireAuth, requireRole(['business_user', 'super_admin']), async (req, res, next) => {
  try {
    const key = decodeURIComponent(String(req.query.key || ''));
    const eventId = req.query.eventId;
    if (!key.startsWith('local://')) {
      return res.status(400).json({ message: 'Invalid key' });
    }

    let event = null;
    if (eventId) {
      event = await req.repos.clips.getById(eventId);
    } else {
      event = await req.repos.clips.findByStorageKey(key);
    }

    if (!event) return res.status(404).json({ message: 'Event not found' });
    if (req.user.role !== 'super_admin' && req.user.tenantId !== event.tenantId) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    if (!isKeyAllowedForEvent(key, event)) {
      return res.status(403).json({ message: 'Forbidden' });
    }
    const localPath = key.replace('local://', '').replace(/^\/+/, '');
    const absPath = path.join(dataRoot, localPath);
    if (!absPath.startsWith(dataRoot)) {
      return res.status(400).json({ message: 'Invalid path' });
    }
    if (!fs.existsSync(absPath)) {
      return res.status(404).json({ message: 'File not found' });
    }
    return res.sendFile(absPath);
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
