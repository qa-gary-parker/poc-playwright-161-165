import { env, independent, test } from './shop.ts';

// Dependency B, polluter: switches maintenance mode on and never switches it off
test('admin: enable maintenance mode', async () => {
  await env.setRecord('maintenance', 'on');
});
independent('admin', 1);
