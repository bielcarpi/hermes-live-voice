# Background tasks

When you ask for something by voice that takes a while, the gateway starts it as its own Hermes run and answers right away. You can keep talking, end voice, or close the window. The task keeps running, and the result waits in the task list.

## States

| State | What it means |
| --- | --- |
| `accepted` | Being sent to Hermes |
| `queued` | Waiting for another task to finish |
| `running` | Hermes is working on it |
| `stopping` | You asked to stop it, and Hermes hasn't confirmed yet |
| `completed` | Done, with a result |
| `failed` | Hermes reported a failure, or restarted before it finished |
| `cancelled` | Stopped |
| `unknown` | The gateway lost track of it. It may or may not have finished |

You get a notification when a task ends. It counts as new until you open the task list and close it again, so you don't miss one that finished while voice was off. If voice is on and nobody is talking, you also hear it. With Gemini the spoken notice sometimes doesn't come.

## One at a time

Tasks run one at a time, because two tasks editing the same project get in each other's way. The rest wait in a queue.

If you set `HERMES_LIVE_TRUST_DECLARED_READ_ONLY=true`, tasks that the voice model describes as read-only, on different things, can run together, up to `HERMES_LIVE_MAX_CONCURRENT_TASKS`. The model decides what counts as read-only, so turn it on only if a wrong guess can't do damage.

## Follow-ups

A follow-up starts a new task that gets the result of a finished one. It's a new run, not the old one resumed.

## When something restarts

| What stopped | What happens |
| --- | --- |
| Voice, the window, or the voice provider | Nothing. Tasks keep running |
| The gateway | It reads its list from disk and picks up running tasks where they are. Queued tasks start when you next open voice |
| Hermes | Running tasks are lost. They show as `failed` with a note that Hermes restarted, or as `unknown` if Hermes no longer knows them |

A task that failed this way may have done part of its work. Check before you run it again.

## Blocked by a task the gateway lost

If the connection breaks at the moment a task is sent to Hermes, the gateway can't tell whether Hermes got it. It never sends it twice. The task shows as `unknown`, and new tasks that could clash with it wait.

To unblock them:

1. Stop the gateway with `hermes-live service stop`, and restart Hermes so nothing is still running.
2. Run `hermes-live tasks unresolved` to see the task, and check what it did.
3. Run `hermes-live tasks contain <taskId> --confirm-contained`.
4. Start the gateway with `hermes-live service start`.

If the gateway crashed and won't start because the task file is locked, make sure no gateway is running, then run `hermes-live tasks unlock --confirm-no-gateway`.

## Approvals

Live Voice can't approve anything. If a task needs your approval, the gateway denies it and stops the task. Run that work in Hermes's own chat instead.

## Where tasks are stored

Tasks are in `~/.hermes/hermes-live/tasks-v1.json`, readable only by you. The file has prompts and results, so treat a backup of it like your chat history. If it's damaged, the gateway refuses to start instead of clearing it.

Finished tasks are kept for seven days (`HERMES_LIVE_TASK_RETENTION_HOURS`), and about 200 of them (`HERMES_LIVE_TASK_HISTORY_LIMIT`). Don't go back to an older version of the gateway with a file that a newer one has written.
