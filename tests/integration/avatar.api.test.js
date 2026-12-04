
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  bearer,
  buildTestApp,
  registerAs,
  SITA,
  RAM,
} from '../helpers.js';
import { makeImage } from '../fakes/images.js';
import { MemoryStorage } from '../fakes/memory.storage.js';

const USERS = '/api/v1/users';

describe('Avatar API', () => {
  let app;
  let storage;
  let sita;
  let ram;

  beforeEach(async () => {
    storage = new MemoryStorage();
    ({ app } = await buildTestApp({ storage }));
    sita = await registerAs(app, SITA);
    ram = await registerAs(app, RAM);
  });

  it('requires authentication to upload an avatar', async () => {
    const image = await makeImage();

    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .attach('avatar', image, 'avatar.png');

    expect(res.status).toBe(401);
  });

  it('allows a user to upload their own avatar', async () => {
    const image = await makeImage();

    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token))
      .attach('avatar', image, 'avatar.png');

    expect(res.status).toBe(200);
    expect(storage.files.size).toBe(3);
  });

  it('does not allow uploading another user avatar', async () => {
    const image = await makeImage();

    const res = await request(app)
      .post(`${USERS}/${ram.user.id}/avatar`)
      .set(bearer(sita.token))
      .attach('avatar', image, 'avatar.png');

    expect(res.status).toBe(403);
  });

  it('rejects invalid image bytes', async () => {
    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token))
      .attach('avatar', Buffer.from('not an image'), {
        filename: 'fake.png',
        contentType: 'image/png',
      });

    expect(res.status).toBe(400);
  });

  it('rejects unsupported MIME types', async () => {
    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token))
      .attach('avatar', Buffer.from('test'), {
        filename: 'file.txt',
        contentType: 'text/plain',
      });

    expect(res.status).toBe(415);
  });

  it('rejects an unexpected multipart field name', async () => {
    const image = await makeImage();

    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token))
      .attach('file', image, 'avatar.png');

    expect(res.status).toBe(400);
  });

  it('rejects a request with no uploaded file', async () => {
    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token))
      .field('description', 'My avatar');

    expect(res.status).toBe(400);
  });

  it('deletes an existing avatar and its stored variants', async () => {
    const image = await makeImage();

    await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token))
      .attach('avatar', image, 'avatar.png');

    expect(storage.files.size).toBe(3);

    const res = await request(app)
      .delete(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token));

    expect(res.status).toBe(200);
    expect(storage.files.size).toBe(0);
    expect(res.body.data.avatar).toBeNull();
  });

  it('removes old variants when replacing an avatar', async () => {
    const first = await makeImage();
    const second = await makeImage({ width: 400, height: 400 });

    await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token))
      .attach('avatar', first, 'first.png');

    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar`)
      .set(bearer(sita.token))
      .attach('avatar', second, 'second.png');

    expect(res.status).toBe(200);
    expect(storage.files.size).toBe(3);
  });

  it('creates a presigned upload URL', async () => {
    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar/presign`)
      .set(bearer(sita.token))
      .send({ contentType: 'image/png', size: 1000 });

    expect(res.status).toBe(201);
    expect(res.body.data.url).toContain('X-Amz-Signature=fake');
    expect(res.body.data.method).toBe('PUT');
    expect(res.body.data.key).toContain(`incoming/${sita.user.id}/`);
  });

  it('rejects an oversized presigned upload request', async () => {
    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar/presign`)
      .set(bearer(sita.token))
      .send({ contentType: 'image/png', size: 10_000_000 });

    expect(res.status).toBe(413);
  });

  it('does not allow a user to presign an upload for someone else', async () => {
    const res = await request(app)
      .post(`${USERS}/${ram.user.id}/avatar/presign`)
      .set(bearer(sita.token))
      .send({ contentType: 'image/png', size: 1000 });

    expect(res.status).toBe(403);
  });

  it('completes a valid direct upload', async () => {
    const image = await makeImage();
    const key = `incoming/${sita.user.id}/test-upload`;

    await storage.put(key, image, 'image/png');

    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar/complete`)
      .set(bearer(sita.token))
      .send({ key });

    expect(res.status).toBe(200);
    expect(storage.files.size).toBe(3);
    expect(storage.files.has(key)).toBe(false);
  });

  it('rejects completing another user upload', async () => {
    const key = `incoming/${ram.user.id}/test-upload`;

    const res = await request(app)
      .post(`${USERS}/${sita.user.id}/avatar/complete`)
      .set(bearer(sita.token))
      .send({ key });

    expect(res.status).toBe(403);
  });

  it('requires authentication to delete an avatar', async () => {
    const res = await request(app)
      .delete(`${USERS}/${sita.user.id}/avatar`);

    expect(res.status).toBe(401);
  });
});
