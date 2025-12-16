process.env.NODE_ENV = 'test';
process.env.PERSISTENCE_DRIVER = 'memory';

const request = require('supertest');
const { app } = require('../src/app');
const { resetDbToDefaults } = require('../src/data/store');

async function resetStore() {
  resetDbToDefaults();
}

async function loginDemoUser() {
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: 'owner@demomart.test', password: 'owner123' });
  return res.body;
}

async function registerUser(email) {
  const res = await request(app)
    .post('/api/auth/register')
    .send({
      name: 'Test User',
      email,
      password: 'password123',
      businessName: 'Test Biz',
    });
  return res.body;
}

module.exports = {
  app,
  resetStore,
  loginDemoUser,
  registerUser,
};
