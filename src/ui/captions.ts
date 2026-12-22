/** Mission control. Deadpan, short, never cruel. `{x}` is filled in by the caller. */
export const LINES = {
  orbit: [
    'Trajectory nominal. Nominal is subjective.', 'All systems green. We painted them.', 'You have the controls. We have the paperwork.',
    'Weather at the landing site: about to change.', 'Reminder: this vehicle is a rental.', 'Go for whatever this is.', 'Landing legs were an optional extra.',
    'The checklist ends here. Improvise.', 'Guidance is asking what the plan is.', 'We are showing a fault in the pilot.', 'Good news: it is all downhill.',
    'Flight plan received. It is a drawing of a fire.', 'Insurance has joined the call. Muted.', 'Please keep the vehicle inside space until further notice.',
  ],
  orbitIdle: ['Those satellites are somebody’s. Just saying.', 'Traffic is light. Fix that.', 'Orbit is getting crowded. You could help.', 'Every one of those has a claims department.', 'Gold means expensive.'],
  comsat: ['Four hundred channels. All of them static.', 'Sports bars across Ohio have gone quiet.', 'That call may no longer be monitored.'],
  spy: ['That was a weather satellite. That is the story.', 'Someone unlisted would like a word.', 'Officially, nothing happened. Expensively.'],
  telescope: ['It saw you coming. Thirteen billion years ago.', 'Astronomy has been postponed.', 'It took eleven years to polish that mirror.'],
  cubesat: ['Extra credit denied.', 'That was somebody’s thesis.', 'The science fair has been informed.'],
  station: ['Check-in is no longer at three.', 'The minibar alone was nine million.', 'Breakfast is no longer included.'],
  dish: ['Buffering.', 'Your video call has dropped. So has the satellite.', 'Rural broadband will be another two to six weeks.'],
  roadster: ['There goes the resale value.', 'It had one careful owner.', 'Exchange insurance details, please.'],
  toolbag: ['We have been looking for that.', 'Found the 10 mm.', 'Missing since a spacewalk. Now missing harder.'],
  mult: ['Multiplier acquired. Accounting is stretching.', 'Everything now costs more. Like airports.', 'Premiums adjusted. Upward.', 'Inflation, on demand.'],
  half: ['Safety briefing attended. Terrible for business.', 'Environmental review complete. Fun halved.', 'You hit the paperwork.'],
  fuel: ['Fuel on board. Fire later.', 'Topped up. The tank is also the warhead.', 'More propellant. The furniture is nervous.'],
  cash: ['Deductible waived. Someone will be fired for that.', 'Fifty million, no questions. For now.'],
  entry: ['Entry interface. Please do not touch the walls.', 'Exterior now 1,600 degrees. Interior: also bad.', 'Communications blackout. Finally, some peace.', 'That glow is the warranty.', 'Heat shield performing as budgeted.'],
  approach: [
    'The city has been evacuated. The parking has not.', 'Landing pad is on the left. You are not going to the left.', 'City in sight. The city would rather not be.',
    'You are cleared to land. Please specify what on.', 'Local time: rush hour.', 'The skyline is as good as it will ever look.', 'Real estate agents are calling it a buyer’s market.', 'Air traffic control has gone home.',
  ],
  burn: ['Accelerating toward the ground. Bold.', 'That is the go-faster button.', 'Most pilots use that to slow down.', 'Throttle up. Property values down.', 'Fuel is speed now, or boom later.'],
  dry: ['Fuel at zero. Commitment at one hundred.', 'Tank empty. Gravity has volunteered.', 'You are now a very expensive dart.'],
  blimp: ['The blimp has been discontinued.', 'Ad campaign had tremendous impact.'], weatherballoon: ['It was, in fact, a weather balloon.', 'Forecast: unavailable.'],
  drone: ['Your package has been delayed.', 'Delivered. Everywhere.'], banner: ['The banner said WILL YOU MARRY ME.', 'That ad was already paid for.'],
  impactBuilding: ['Contact.', 'That was a load-bearing building.', 'We have touchdown. Through several floors.', 'They had just finished the lobby.'],
  impactGround: ['The ground has been located.', 'Landing confirmed. Landing rejected.', 'We had a whole pad for this.'],
  impactWater: ['Splashdown. Technically that is a success.', 'That is the harbour. The city is north.', 'Fish were not in the risk assessment.'],
  impactVehicle: ['You have been in a minor traffic incident.', 'They will say you came out of nowhere. Fair.', 'Whose fault this is will be hard to argue.'],
  collapse: ['It was going to be converted to condos anyway.', 'The building has resigned.', 'Structural engineers are taking notes.', 'Timber.', 'The view from the ground floor just improved.', 'That one leaned in.'],
  tank: ['The refinery is having a moment.', 'Everything there was flammable. It said so on the sign.', 'Days since last incident: zero.'],
  gas: ['Pump number four is now pump number none.', 'Unleaded. Unhinged.', 'That will affect prices.'],
  fireworks: ['Happy new year.', 'Best show in town. Only show in town.', 'The fire marshal is applauding, reluctantly.'],
  transformer: ['The microwaves now read 12:00.', 'Lights out on the east side.', 'City-wide reboot in progress.'],
  propane: ['Grilled cheese: extra crispy.', 'Lunch is served. Everywhere.'],
  pileup: ['{n} vehicles. One claim form.', 'Traffic report: yes.', 'The carpool lane is now everybody.', 'That is not how you merge.', 'Seventeen podcasts just stopped.'],
  donut: ['The donut is moving. Repeat, the donut is moving.', 'It rolls. Of course it rolls.', 'Nobody insured the donut.'],
  ready: ['There is still fuel in there, you know.', 'Remaining propellant: enough.', 'Legal says do not press the button.', 'The button is lit. We did not light it.'],
  boom: ['Legal has left the call.', 'That was the rest of the fuel.', 'And there goes the second opinion.', 'Unscheduled. Rapid. Disassembled.', 'That was not in the simulation.'],
  settled: ['Dust settling. Lawyers rising.', 'Please hold for your invoice.', 'We will need a bigger form.', 'Nobody touch anything. There is nothing left to touch.', 'Stand by for the adjuster.'],
  nothing: ['You missed. The city. All of it.', 'An empty field has filed no complaints.', 'Technically our best landing.'],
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
    if (!c && now < this.quietUntil && priority < 3) return;
    const pool = LINES[key]; let i = this.last.get(key) ?? Math.floor(Math.random() * pool.length);
    i = (i + 1) % pool.length; this.last.set(key, i);
    const text = pool[i].replace(/\{(\w+)\}/g, (_, k) => String(vars?.[k] ?? ''));
    this.current = { text, at: now, until: now + 1.9 + text.length * 0.045, priority };
  }
  tick(now: number): void { if (this.current && now > this.current.until + 0.5) { this.current = null; this.quietUntil = now + 1.6; } }
  clear(): void { this.current = null; this.quietUntil = 0; }
}
