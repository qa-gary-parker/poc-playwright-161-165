import { env, independent, test } from './shop.ts';

// Dependency A, first half: creates a user and leaves it behind
test('users: sign up', async () => {
  await env.setRecord('user', 'ada');
});
independent('users', 1);
