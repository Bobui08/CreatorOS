# kinetic-counter-hook

**Purpose.** A frame-0 hook that works without sound: a number that keeps climbing (a loop, a cost, retries), then a hard
limit that stops it. Good for "something runs away, here is the stop".

**Timeline (fallback, 8 s).**
- b1 0-2.8: the counter climbs ever faster (linear + cubic), vertical smear grows with speed, a log wall scrolls behind in 3D, red pulse, small shake.
- b2 2.8-5.6: a lime bar slams down from above (overshoot), white flash, the counter snaps back to the limit, colour turns lime, a "STOPPED" stamp lands.
- b3 5.6-8.0: the counter block rises and shrinks, the headline wipes in word by word, three chips flip in with depth.

**Techniques.** Counter value from t only; text-shadow smear for speed; the log wall is drawn ONCE on a canvas (texture,
not reading text, so it does not trip the 30 px rule) and moved with CSS 3D; a dark radial plate keeps the number readable
over busy texture; outBack for impact; clip-style word wipes (inline-block overflow hidden + translateY 110%).

**Assets.** None. **Rights.** Original work for WR-01.

**Adapt.** START/PEAK/LIMIT are SAMPLE numbers: use only numbers from brief facts or the narration (WR checks it). Tie the
slam to the line of the narration that names the limit (SFX: impact/stamp at the slam).

**Known weaknesses.** y 1100-1400 is empty during b1-b2 (WR's captions sit at 1400-1570); fill it if the beat is long.
