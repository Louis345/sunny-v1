# TUTOR-04: the road to the prize

**Type:** fix and finish · **Status:** built, approved by the owner 2026-12-20 · **For:** both children

**Why:** a child filled all five bars and kept practicing, because the door kept glowing and nothing showed her that a test
comes next. She asked out loud whether to do one more, and her companion was asleep. The screen misled her.

**Story:** As a child, I can see every step to my prize, I know when I am done for today, and when I win it I can play it.

## What she gets

| When | What she sees | What she can do |
|---|---|---|
| Practicing | The whole road: 5 stars, moon, challenge, prize. A marker shows where she is | Practice. Each finished set moves her one star |
| Fifth star lights | Her marker moves to the moon. Her companion stays quiet unless asked | Nothing more today. The door is asleep |
| The next day | The door wakes up showing the challenge | Take the 10-question challenge, on her own |
| She does not pass | Her marker goes back to the first star. No score, no red X | A lesson on what she missed, then practice again |
| She passes | The unlock show, then one big Play button | Play the prize at once. The first game uses no call time |
| After that | The prize is lit in Games on a FaceTime call | Play it on any call. It is hers for good, and uses call time like other games |
| The tutor door after a win | Asleep | Nothing, until the owner adds a new prize |

Passing is unchanged: 8 of 10, with at least 3 of the 4 word problems.

**Owner exception (2026-12-20):** the owner may open one waiting challenge on the day the stars fill
(`npx tsx src/bonus/openChallengeEarly.ts <childId>`). It fits that one meter, the rule above stays for everyone else, and
the result is recorded as `sameDay`, so it is never counted as proof that the skill lasted overnight. Day 30 and 60 still check that.

## Her companion is a proctor (owner, 2026-12-20)

Tutor mode is quiet mode: strictly learning, no games, no chat. It finds out what she really knows and what holds.

- **On the road screen** her portrait sits in the right-hand corner. She never speaks first. If the child asks how it works
  (what is next, am I done, when is the challenge, how do I get my prize), she answers briefly with the true facts, in her
  own words, and goes quiet again. No need to say her name.
- **She never helps with the learning:** no hints, no answers, no teaching, no telling her how she did. Chat gets a short,
  kind "after tutor time".
- **In practice, lessons and the challenge** the portrait is gone and she is mute.
- **The prize is played outside tutor mode.** The Play button leaves the tutor room first.

## Done when

- [ ] Every step to the prize shows from the first visit, with the marker on the right one.
- [ ] With five stars lit, the door sleeps and no practice set can start until the challenge is taken.
- [ ] Her companion never speaks first anywhere in tutor mode.
- [ ] On the road screen a how-it-works question gets a short answer without her companion's name. In practice, a lesson or the challenge nothing does.
- [ ] Asked for help with the skill on the road screen, she gives none.
- [ ] The next day the door shows the challenge.
- [ ] The Play button appears only after a pass, and opens the prize.
- [ ] If she leaves before pressing Play, the prize is still in Games on a call.
- [ ] After a win the door sleeps, and no new skill or practice starts until there is a new prize.
- [ ] A child who already has five stars keeps them.

## Two exceptions to the sleeping door

- **Urgent homework help** still opens it, because that is for a school test and not for the prize.
- **The day 30 and day 60 checks** still open it once each, to see whether she kept the skill. Missing one never takes the prize away.

## How we will know it worked

- **Success:** no practice set is started after the fifth star, and a child can say how she gets the prize when asked.
- **Failed:** a child is still confused about what is next. Then we change the drawing, not add words.
- Checked again 30 days after it is installed.

## Not in this ticket

A second prize, changes to the questions, and the Classroom.
