# An answer goes where the question was written: the runs

Read on 2026-12-24 in the Ouroboros harness, with the change in [ouroboros](https://github.com/ourostack/ouroboros). Each run gave a fresh Claude Opus 5.6 session (high effort) the prompt the real engine built for a made-up chat, with stand-in tools that send nothing. A script without a model graded where each message landed. Before: 5 runs a case. After: 10 runs a case.

What changed between them: the wording for inline replies no longer calls them a rare exception, the instructions say that final text goes to the main chat, and each message that shares a turn shows its own id.

| Case | Before | After |
| --- | --- | --- |
| Threaded messages, 10 cases | 0/50 | 100/100 |
| Ordinary, group and closing messages, 7 cases | 35/35 | 70/70 |

The threaded cases: a reply in a thread (plain, and after a lookup), the same in Telegram and Teams, two threads in one turn, a second thread mid-turn, both at once, a thread and the main chat together, a new topic inside the thread, and a group thread. The others: an ordinary message (plain, after a lookup, and in Telegram), a new topic in the main chat, a group question, a group message meant for someone else, and a closing thanks.

An earlier round had all of this except the line in the standing instructions, and got 95 of the 100 threaded runs right. The three cases whose grading or timing was corrected after the first "before" round were run again on the old wording, and still scored 0 of 15.
