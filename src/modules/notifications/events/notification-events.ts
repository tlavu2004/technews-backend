import { filter, map, merge, of, Subject, takeUntil, timer } from 'rxjs';

const changes = new Subject<string>();

export function notifyRecipient(userId: { toString(): string }) {
  changes.next(userId.toString());
}

export function streamNotificationChanges(recipientId: string) {
  return merge(
    changes.pipe(
      filter(userId => userId === recipientId),
      map(() => ({ type: 'notifications-changed', data: {} })),
    ),
    of({ type: 'notifications-changed', data: {} }),
    timer(20_000, 20_000).pipe(map(() => ({ type: 'heartbeat', data: {} }))),
  ).pipe(takeUntil(timer(120_000)));
}
