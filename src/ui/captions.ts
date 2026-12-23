/** Mission control. Deadpan, short, never cruel. `{x}` is filled in by the caller. */
export const LINES = {
  orbit: [
    'Trajectory nominal. Nominal is subjective.', 'All systems green. We painted them.', 'You have the controls. We have the paperwork.',
    'Weather at the landing site: about to change.', 'Reminder: this vehicle is a rental.', 'Go for whatever this is.', 'Landing legs were an optional extra.',
    'The checklist ends here. Improvise.', 'Guidance is asking what the plan is.', 'We are showing a fault in the pilot.', 'Good news: it is all downhill.',
    'Flight plan received. It is a drawing of a fire.', 'Insurance has joined the call. Muted.', 'Please keep the vehicle inside space until further notice.',
  ],
  orbitIdle: ['Those satellites are somebody’s. Just saying.', 'Traffic is light. Fix that.', 'Orbit is getting crowded. You could help.', 'Every one of those has a claims department.', 'Gold means expensive.'],
  comsat: ['Four hundred channels. All of them static.', 'Sports bars in three time zones have gone quiet.', 'That call may no longer be monitored.'],
  spy: ['That was a weather satellite. That is the story.', 'Someone unlisted would like a word.', 'Officially, nothing happened. Expensively.'],
  telescope: ['It saw you coming. Thirteen billion years ago.', 'Astronomy has been postponed.', 'It took eleven years to polish that mirror.'],
  cubesat: ['Extra credit denied.', 'That was somebody’s thesis.', 'The science fair has been informed.'],
  station: ['Check-in is no longer at three.', 'The minibar alone was nine million.', 'Breakfast is no longer included.'],
  dish: ['Buffering.', 'Your video call has dropped. So has the satellite.', 'Rural broadband will be another two to six weeks.'],
  roadster: ['There goes the resale value.', 'It had one careful owner.', 'Exchange insurance details, please.'],
  ringship: ['That was not docking.', 'It was called the Endurable. Was.', 'There were easier ways to cancel the lease.'],
  toolbag: ['We have been looking for that.', 'Found the 10 mm.', 'Missing since a spacewalk. Now missing harder.'],
  mult: ['Multiplier acquired. Accounting is stretching.', 'Everything now costs more. Like airports.', 'Premiums adjusted. Upward.', 'Inflation, on demand.'],
  half: ['Safety briefing attended. Terrible for business.', 'Environmental review complete. Fun halved.', 'You hit the paperwork.'],
  fuel: ['Fuel on board. Fire later.', 'Topped up. The tank is also the warhead.', 'More propellant. The furniture is nervous.'],
  cash: ['Deductible waived. Someone will be fired for that.', 'Fifty million, no questions. For now.'],
  deorbit: ['It is coming down too. Just not as fast.', 'Orbit was load-bearing, it turns out.', 'What goes up is now everybody’s problem.', 'Debris will arrive shortly after you do.'],
  dockStart: ['Match the roll. Arrive slowly. That is the whole manual.', 'Docking guidance is you.', 'Nice and slow. For once.', 'The paint is original. Please.'],
  dockGood: ['Docked. The paperwork calls this borrowing.', 'Capture confirmed. {n} tanks and no questions.', 'You now fly something the size of a courthouse.'],
  dockAte: ['A key was available.', 'They will want that back in one piece.', 'The port was right there.'],
  tli: ['That is not the way to the city.', 'This is not on the flight plan.', 'We appear to be leaving. Is that on purpose.'],
  tliDenied: ['Nice idea. You have one tank.', 'You will need a bigger ship for that.', 'Fuel gauge says no.'],
  lunar: ['We do not have a policy for this.', 'Coverage ended a while back.', 'Mind the heritage.', 'Low gravity. Same premiums.'],
  lunarDark: ['Nothing on this side. That is the official position.', 'Those lights are not ours.', 'Somebody has been building without a permit.'],
  lunarHit: ['That was protected.', 'It had been there for years. Or longer.', 'We do not have a form in that language.', 'Neighbourly relations have cooled.'],
  nudgeLow: ['The Moon did not notice.', 'It felt that. Barely.', 'Tides unaffected. For now.'],
  nudgeMid: ['It moved. Things that size should not.', 'The tides would like a word.', 'Calendars may need adjusting.'],
  nudgeHigh: ['So close. It is thinking about it.', 'It is wobbling like a plate.', 'One firm push short of a very bad day.'],
  nudgeAll: ['That was holding the Moon up.', 'It says here not to touch that.'],
  entry: ['Entry interface. Please do not touch the walls.', 'Exterior now 1,600 degrees. Interior: also bad.', 'Communications blackout. Finally, some peace.', 'That glow is the warranty.', 'Heat shield performing as budgeted.'],
  approach: [
    'The city has been evacuated. The parking has not.', 'Landing pad is on the left. You are not going to the left.', 'City in sight. The city would rather not be.',
    'You are cleared to land. Please specify what on.', 'Local time: rush hour.', 'The skyline is as good as it will ever look.', 'Real estate agents are calling it a buyer’s market.', 'Air traffic control has gone home.',
  ],
  burn: ['Accelerating toward the ground. Bold.', 'That is the go-faster button.', 'Most pilots use that to slow down.', 'Throttle up. Property values down.', 'Fuel is speed now, or boom later.'],
  mach1: ['Mach 1. The windows had it coming.', 'That was the sound barrier. It was also insured.', 'You are now louder than your insurer.'],
  mach2: ['Mach 2. Steering is now a suggestion.', 'The noise complaint will arrive after you do.'],
  mach3: ['Mach 3. You are the fastest claim we have ever processed.', 'Nothing on this vehicle was tested at this speed.'],
  mach4: ['There is no box on the form for that speed.', 'Mach 4. In that. Remarkable.'],
  dry: ['Fuel at zero. Commitment at one hundred.', 'Tank empty. Gravity has volunteered.', 'You are now a very expensive dart.'],
  ufo: ['Nothing happened up there. Please drive on.', 'That was a weather balloon. It had windows.', 'There is no form for that. There was never a form for that.'],
  mint: ['The navy saw nothing, and has it on video.', 'It had no wings. It has an excellent lawyer.', 'We are told that was a bird. A round one.'],
  biped: ['That was a bear. Upright. Disappointed.', 'It has asked not to be named.', 'Every photo of that will be out of focus.'],
  blimp: ['The blimp has been discontinued.', 'Ad campaign had tremendous impact.'], weatherballoon: ['It was, in fact, a weather balloon.', 'Forecast: unavailable.'],
  drone: ['Your package has been delayed.', 'Delivered. Everywhere.'], banner: ['The banner said WILL YOU MARRY ME.', 'That ad was already paid for.'],
  impactBuilding: ['Contact.', 'That was a load-bearing building.', 'We have touchdown. Through several floors.', 'They had just finished the lobby.'],
  impactGround: ['The ground has been located.', 'Landing confirmed. Landing rejected.', 'We had a whole pad for this.'],
  impactWater: ['Splashdown. Technically that is a success.', 'That is the harbour. The city is north.', 'Fish were not in the risk assessment.'],
  impactVehicle: ['You have been in a minor traffic incident.', 'They will say you came out of nowhere. Fair.', 'Whose fault this is will be hard to argue.'],
  impactRing: ['You have parked eighty metres of wheel. Badly.', 'It rolls. Nobody mentioned it rolls.', 'That was rated for vacuum, not for retail.'],
  landing: ['Your satellite has arrived.', 'Delivery attempted. Successfully.', 'That one is from earlier.', 'Return to sender.', 'It had another eleven years on the warranty.'],
  chain: ['{n} explosions, one signature.', 'Each of those is billed separately.', 'It is going around.'],
  compound: ['Totalled twice. We will need a second form.', 'That car has now been written off more than once.', 'It can always get worse. Ask the sedan.'],
  spill: ['Somebody should mop that up. Quickly.', 'That is fuel. It is on the ground. You are on fire.', 'Wet floor sign: not deployed.'],
  tnt: ['The TNT Factory has completed its final order.', 'Everything in there worked exactly as advertised.', 'Quality control: passed.'],
  meltdown: ['It is making a noise it does not normally make.', 'The reactor has some concerns.', 'All the lights on the panel are the same colour now.'],
  reactor: ['Clean energy. Briefly.', 'That one is on a different form.', 'The plant has exceeded its annual output.'],
  quake: ['Seismic event, magnitude {n}. Self-inflicted.', 'Magnitude {n}. The geologists want their weekend back.'],
  failsafe: ['That was a failsafe. We are told there are others.', 'It is fine. There is a backup. There was a backup.', 'Nobody remembers what that one did.', 'Something has stopped beeping.', 'Probably decorative.'],
  siloCalm: ['It is fine. Suspiciously fine.', 'That silo did not move. Unusual, for grain.', 'The grain is very well protected.'],
  siloStir: ['Something down there woke up, and went back to sleep.', 'The grain asked for a code.', 'It beeped. Grain should not beep.'],
  siloLaunch: ['That was not grain.'],
  collapse: ['It was going to be converted to condos anyway.', 'The building has resigned.', 'Structural engineers are taking notes.', 'Timber.', 'The view from the ground floor just improved.', 'That one leaned in.'],
  tank: ['The refinery is having a moment.', 'Everything there was flammable. It said so on the sign.', 'Days since last incident: zero.'],
  gas: ['Pump number four is now pump number none.', 'Unleaded. Unhinged.', 'That will affect prices.'],
  fireworks: ['Happy new year.', 'Best show in town. Only show in town.', 'The fire marshal is applauding, reluctantly.'],
  transformer: ['The microwaves now read 12:00.', 'Lights out on the east side.', 'City-wide reboot in progress.'],
  propane: ['Grilled cheese: extra crispy.', 'Lunch is served. Everywhere.'],
  pileup: ['{n} vehicles. One claim form.', 'Traffic report: yes.', 'The carpool lane is now everybody.', 'That is not how you merge.', 'Seventeen podcasts just ended mid-sentence.'],
  donut: ['The donut is moving. Repeat, the donut is moving.', 'It rolls. Of course it rolls.', 'Nobody insured the donut.'],
  ready: ['There is still fuel in there, you know.', 'Remaining propellant: enough.', 'Legal says do not press the button.', 'The button is lit. We did not light it.'],
  boom: ['Legal has left the call.', 'That was the rest of the fuel.', 'And there goes the second opinion.', 'Unscheduled. Rapid. Disassembled.', 'That was not in the simulation.'],
  settled: ['Dust settling. Lawyers rising.', 'Please hold for your invoice.', 'We will need a bigger form.', 'Nobody touch anything. There is nothing left to touch.', 'Stand by for the adjuster.'],
  nothing: ['You missed. The city. All of it.', 'An empty field has filed no complaints.', 'Only the rocket. That is almost responsible.'],
} as const satisfies Record<string, readonly string[]>;
export type CaptionKey = keyof typeof LINES;

interface Shown { text: string; at: number; until: number; priority: number; }
/** One line at a time. New lines need a gap unless they matter more than what is showing. */
export class Captions {
  current: Shown | null = null;
  private last = new Map<CaptionKey, number>();
  private quietUntil = 0;

  say(key: CaptionKey, now: number, priority = 1, vars?: Record<string, string | number>): void {
    const c = this.current;
    if (c && now < c.until && (priority <= c.priority || now - c.at < 1.1)) return;
    if (!c && now < this.quietUntil && (priority < 3 || this.quietUntil === Infinity)) return;
    const pool = LINES[key]; let i = this.last.get(key) ?? Math.floor(Math.random() * pool.length);
    i = (i + 1) % pool.length; this.last.set(key, i);
    const text = pool[i].replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k] ?? ''));
    this.current = { text, at: now, until: now + 1.9 + text.length * 0.045, priority };
  }
  tick(now: number): void { if (this.current && now > this.current.until + 0.5) { this.current = null; this.quietUntil = Math.max(this.quietUntil, now + 1.6); } }
  /** Let the current line go. */
  hush(now: number): void { if (this.current) this.current.until = Math.min(this.current.until, now); this.quietUntil = Infinity; }
  clear(): void { this.current = null; this.quietUntil = 0; }
}
