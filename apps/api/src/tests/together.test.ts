import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { app } from '../app';
import { login } from './setup';

describe('Together: referrals, friends, spaces, permissions and shared goals/tasks', () => {
  it('connects friends via referral code, creates a private space and enforces membership', async () => {
    const alice = await login(app, 'Alice');
    const bob = await login(app, 'Bob');
    const carol = await login(app, 'Carol');

    const referrals = await alice.agent.get('/v1/referrals').set('Authorization', alice.auth);
    expect(referrals.status).toBe(200);
    const code = referrals.body.data.code as string;
    expect(code).toMatch(/^LP/);

    const selfRedeem = await alice.agent.post('/v1/referrals/redeem').set('Authorization', alice.auth).send({ code });
    expect(selfRedeem.status).toBe(400);
    const redeemed = await bob.agent.post('/v1/referrals/redeem').set('Authorization', bob.auth).send({ code });
    expect(redeemed.status).toBe(201);
    const spaceId = redeemed.body.data.space.id as string;
    const again = await bob.agent.post('/v1/referrals/redeem').set('Authorization', bob.auth).send({ code });
    expect(again.status).toBe(409);

    const aliceFriends = await alice.agent.get('/v1/friends').set('Authorization', alice.auth);
    expect(aliceFriends.body.data.some((f: { userId: string; spaceId: string }) => f.userId === bob.userId && f.spaceId === spaceId)).toBe(true);
    const bobSpaces = await bob.agent.get('/v1/spaces').set('Authorization', bob.auth);
    expect(bobSpaces.body.data).toHaveLength(1);
    expect(bobSpaces.body.data[0].members).toHaveLength(2);

    const carolPeek = await carol.agent.get(`/v1/spaces/${spaceId}`).set('Authorization', carol.auth);
    expect(carolPeek.status).toBe(404);
    const carolTasks = await carol.agent.post(`/v1/spaces/${spaceId}/tasks`).set('Authorization', carol.auth).send({ title: 'Sneak in' });
    expect(carolTasks.status).toBe(404);

    const block = await alice.agent.post('/v1/blocks').set('Authorization', alice.auth).send({ userId: bob.userId });
    expect(block.status).toBe(201);
    const bobAfterBlock = await bob.agent.get(`/v1/spaces/${spaceId}`).set('Authorization', bob.auth);
    expect(bobAfterBlock.status).toBe(404);
    const lookup = await carol.agent.get(`/v1/friends/lookup?code=${code}`).set('Authorization', carol.auth);
    expect(lookup.status).toBe(200);
  });

  it('handles friend requests with accept/reject and creates a space on acceptance', async () => {
    const alice = await login(app, 'Alice');
    const carol = await login(app, 'Carol');
    const code = (await alice.agent.get('/v1/referrals').set('Authorization', alice.auth)).body.data.code;
    const requestRes = await carol.agent.post('/v1/friend-requests').set('Authorization', carol.auth).send({ code });
    expect(requestRes.status).toBe(201);
    const requestId = requestRes.body.data.id;

    const incoming = await alice.agent.get('/v1/friend-requests?direction=incoming').set('Authorization', alice.auth);
    expect(incoming.status).toBe(200);
    expect(incoming.body.data).toHaveLength(1);
    expect(incoming.body.data[0].direction).toBe('incoming');

    const accepted = await alice.agent.patch(`/v1/friend-requests/${requestId}`).set('Authorization', alice.auth).send({ action: 'accept' });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.space.id).toBeTruthy();
    const spaces = await carol.agent.get('/v1/spaces').set('Authorization', carol.auth);
    expect(spaces.body.data).toHaveLength(1);
  });

  it('requires agreement on shared goals, tracks contributions idempotently and logs activity/reactions', async () => {
    const alice = await login(app, 'Alice');
    const bob = await login(app, 'Bob');
    await bob.agent.post('/v1/referrals/redeem').set('Authorization', bob.auth).send({ code: (await alice.agent.get('/v1/referrals').set('Authorization', alice.auth)).body.data.code });
    const spaceId = (await alice.agent.get('/v1/spaces').set('Authorization', alice.auth)).body.data[0].id as string;

    const goalRes = await alice.agent.post(`/v1/spaces/${spaceId}/goals`).set('Authorization', alice.auth).send({ title: 'Goa trip', target: 30000, unit: 'INR' });
    expect(goalRes.status).toBe(201);
    expect(goalRes.body.data.status).toBe('pending_agreement');
    const goal = goalRes.body.data;

    const early = await bob.agent.post(`/v1/shared-goals/${goal.id}/contributions`).set('Authorization', bob.auth).send({ amount: 100 });
    expect(early.status).toBe(409);
    const creatorAgree = await alice.agent.patch(`/v1/shared-goals/${goal.id}`).set('Authorization', alice.auth).send({ action: 'agree', expectedVersion: goal.version });
    expect(creatorAgree.status).toBe(409);
    const agreed = await bob.agent.patch(`/v1/shared-goals/${goal.id}`).set('Authorization', bob.auth).send({ action: 'agree', expectedVersion: goal.version });
    expect(agreed.status).toBe(200);
    expect(agreed.body.data.status).toBe('active');

    const c1 = await bob.agent
      .post(`/v1/shared-goals/${goal.id}/contributions`)
      .set('Authorization', bob.auth)
      .set('Idempotency-Key', 'shared-goal-contrib-0001')
      .send({ amount: 1000, note: 'From savings' });
    expect(c1.status).toBe(201);
    const c1Replay = await bob.agent
      .post(`/v1/shared-goals/${goal.id}/contributions`)
      .set('Authorization', bob.auth)
      .set('Idempotency-Key', 'shared-goal-contrib-0001')
      .send({ amount: 1000, note: 'From savings' });
    expect(c1Replay.status).toBe(201);
    expect(c1Replay.body.data.id).toBe(c1.body.data.id);

    const c2 = await alice.agent.post(`/v1/shared-goals/${goal.id}/contributions`).set('Authorization', alice.auth).send({ amount: 500 });
    expect(c2.status).toBe(201);
    const detail = await bob.agent.get(`/v1/shared-goals/${goal.id}`).set('Authorization', bob.auth);
    expect(detail.body.data.current).toBe(1500);
    expect(detail.body.data.memberTotals).toHaveLength(2);

    const activity = await alice.agent.get(`/v1/spaces/${spaceId}/activity`).set('Authorization', alice.auth);
    expect(activity.status).toBe(200);
    expect(activity.body.data.length).toBeGreaterThanOrEqual(2);
    const actId = activity.body.data[0].id;
    const reaction = await bob.agent.post(`/v1/shared-activity/${actId}/reactions`).set('Authorization', bob.auth).send({ type: 'heart' });
    expect([200, 201]).toContain(reaction.status);
    const progress = await alice.agent.get(`/v1/spaces/${spaceId}/progress`).set('Authorization', alice.auth);
    expect(progress.status).toBe(200);
    expect(progress.body.data.goals[0].current).toBe(1500);
  });

  it('enforces shared task assignment acceptance and creator/assignee edit permissions', async () => {
    const alice = await login(app, 'Alice');
    const bob = await login(app, 'Bob');
    await bob.agent.post('/v1/referrals/redeem').set('Authorization', bob.auth).send({ code: (await alice.agent.get('/v1/referrals').set('Authorization', alice.auth)).body.data.code });
    const spaceId = (await alice.agent.get('/v1/spaces').set('Authorization', alice.auth)).body.data[0].id as string;

    const taskRes = await bob.agent.post(`/v1/spaces/${spaceId}/tasks`).set('Authorization', bob.auth).send({ title: 'Book homestay', assigneeId: alice.userId });
    expect(taskRes.status).toBe(201);
    expect(taskRes.body.data.assignmentStatus).toBe('pending');
    const task = taskRes.body.data;

    const bobComplete = await bob.agent.patch(`/v1/shared-tasks/${task.id}`).set('Authorization', bob.auth).send({ status: 'completed', expectedVersion: task.version });
    expect(bobComplete.status).toBe(200);
    const denied = await bob.agent.get(`/v1/spaces/${spaceId}/tasks`).set('Authorization', alice.auth);
    expect(denied.status).toBe(200);

    const task2 = (await bob.agent.post(`/v1/spaces/${spaceId}/tasks`).set('Authorization', bob.auth).send({ title: 'Pack bags', assigneeId: alice.userId })).body.data;
    const notAssignee = await bob.agent.patch(`/v1/shared-tasks/${task2.id}`).set('Authorization', bob.auth).send({ action: 'accept_assignment', expectedVersion: task2.version });
    expect(notAssignee.status).toBe(409);
    const accepted = await alice.agent.patch(`/v1/shared-tasks/${task2.id}`).set('Authorization', alice.auth).send({ action: 'accept_assignment', expectedVersion: task2.version });
    expect(accepted.status).toBe(200);
    expect(accepted.body.data.assignmentStatus).toBe('accepted');
    const completed = await alice.agent.patch(`/v1/shared-tasks/${task2.id}`).set('Authorization', alice.auth).send({ status: 'completed', expectedVersion: accepted.body.data.version });
    expect(completed.status).toBe(200);
    expect(completed.body.data.status).toBe('completed');
  });

  it('supports shared habits opt-in/check-in and shared reminder consent/cancel', async () => {
    const alice = await login(app, 'Alice');
    const bob = await login(app, 'Bob');
    await bob.agent.post('/v1/referrals/redeem').set('Authorization', bob.auth).send({ code: (await alice.agent.get('/v1/referrals').set('Authorization', alice.auth)).body.data.code });
    const spaceId = (await alice.agent.get('/v1/spaces').set('Authorization', alice.auth)).body.data[0].id as string;

    const habitRes = await alice.agent.post(`/v1/spaces/${spaceId}/habits`).set('Authorization', alice.auth).send({ title: 'Evening walk', schedule: { frequency: 'daily', interval: 1 }, timezone: 'Asia/Kolkata' });
    expect(habitRes.status).toBe(201);
    const habit = habitRes.body.data;
    const bobMember = habit.members.find((m: { userId: string }) => m.userId === bob.userId);
    expect(bobMember.optedIn).toBe(false);

    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
    const blocked = await bob.agent.put(`/v1/shared-habits/${habit.id}/checkins/${today}`).set('Authorization', bob.auth).send({ completed: true });
    expect(blocked.status).toBe(400);
    const optIn = await bob.agent.patch(`/v1/shared-habits/${habit.id}`).set('Authorization', bob.auth).send({ optIn: true, expectedVersion: habit.version });
    expect(optIn.status).toBe(200);
    const checked = await bob.agent.put(`/v1/shared-habits/${habit.id}/checkins/${today}`).set('Authorization', bob.auth).send({ completed: true });
    expect(checked.status).toBe(200);
    expect(checked.body.data.completed).toBe(true);

    const future = '2099-01-01';
    const remindRes = await alice.agent.post(`/v1/spaces/${spaceId}/reminders`).set('Authorization', alice.auth).send({ title: 'Trip planning call', scheduledAt: '2027-01-10T10:00:00.000Z', timezone: 'Asia/Kolkata' });
    expect(remindRes.status).toBe(201);
    const reminder = remindRes.body.data;
    const bobRecipient = reminder.recipients.find((r: { userId: string }) => r.userId === bob.userId);
    expect(bobRecipient.consent).toBe('pending');
    const accept = await bob.agent.patch(`/v1/shared-reminders/${reminder.id}`).set('Authorization', bob.auth).send({ action: 'accept', expectedVersion: reminder.version });
    expect(accept.status).toBe(200);
    const updatedReminder = accept.body.data;
    expect(updatedReminder.recipients.find((r: { userId: string }) => r.userId === bob.userId).consent).toBe('accepted');
    const cancelByBob = await bob.agent.patch(`/v1/shared-reminders/${reminder.id}`).set('Authorization', bob.auth).send({ action: 'cancel', expectedVersion: updatedReminder.version });
    expect(cancelByBob.status).toBe(403);
    const cancel = await alice.agent.patch(`/v1/shared-reminders/${reminder.id}`).set('Authorization', alice.auth).send({ action: 'cancel', expectedVersion: updatedReminder.version });
    expect(cancel.status).toBe(200);
    expect(cancel.body.data.cancelledAt).toBeTruthy();
    void future;

    const report = await bob.agent.post('/v1/reports').set('Authorization', bob.auth).send({ subjectId: alice.userId, reason: 'spam', details: 'Test report details for moderation queue.' });
    expect(report.status).toBe(201);
    expect(report.body.data.status).toBe('open');
  });
});
