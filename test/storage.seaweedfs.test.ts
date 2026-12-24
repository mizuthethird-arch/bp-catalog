import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { GenericContainer, Wait, type StartedTestContainer } from 'testcontainers';
import { afterAll, beforeAll } from 'vitest';
import { createS3Storage } from '../src/adapters/storage/s3.js';
import { storageContract, type StorageUnderTest } from './support/storage-contract.js';

const ACCESS = 'bp-catalog';
const SECRET = 'bp-catalog-test-only';
const BUCKET = 'bp-media';
const S3_CONFIG = JSON.stringify({
  identities: [
    {
      name: 'catalog',
      credentials: [{ accessKey: ACCESS, secretKey: SECRET }],
      actions: ['Admin', 'Read', 'Write', 'List'],
    },
  ],
});

let container: StartedTestContainer;
let target: StorageUnderTest;

beforeAll(async () => {
  container = await new GenericContainer('chrislusf/seaweedfs:4.00')
    .withCommand(['server', '-s3', '-s3.config=/etc/seaweedfs/s3.json', '-dir=/data'])
    .withCopyContentToContainer([{ content: S3_CONFIG, target: '/etc/seaweedfs/s3.json' }])
    .withExposedPorts(8333)
    .withWaitStrategy(Wait.forListeningPorts())
    .start();
  const endpoint = `http://${container.getHost()}:${container.getMappedPort(8333)}`;
  const admin = new S3Client({
    endpoint,
    region: 'us-east-1',
    forcePathStyle: true,
    credentials: { accessKeyId: ACCESS, secretAccessKey: SECRET },
  });
  for (let attempt = 0; ; attempt += 1) {
    try {
      await admin.send(new CreateBucketCommand({ Bucket: BUCKET }));
      break;
    } catch (error) {
      if (attempt === 30) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  target = {
    storage: createS3Storage({
      endpoint,
      publicEndpoint: endpoint,
      bucket: BUCKET,
      accessKeyId: ACCESS,
      secretAccessKey: SECRET,
    }),
    async upload(url, bytes, type) {
      return (await fetch(endpoint + url, { method: 'PUT', headers: { 'content-type': type }, body: bytes })).status;
    },
  };
}, 300000);

afterAll(async () => {
  await container.stop();
});

storageContract('SeaweedFS', () => target);
