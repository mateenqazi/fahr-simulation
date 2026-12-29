import type { CarState } from '../../src/core/car';
import { gripOf, type Conditions } from '../../src/core/conditions';
import { Exam, startIn } from '../../src/core/exam';
import { isHidden, SituationPlanner } from '../../src/core/exam/situations';
import { Hazards } from '../../src/core/hazards';
import { Pedestrians } from '../../src/core/pedestrians';
import { seeded } from '../../src/core/random';
import type { Town } from '../../src/core/town';
import { Traffic, type Player, type TrafficCar } from '../../src/core/traffic';
import { driveExam } from './robot';

/** A careful driver in a long test, with everything that belongs to it */
export function longTest(town: Town, seed: number, conditions: Conditions, minutes: number) {
  const hazards = new Hazards(town, seed, { density: 'light', hazards: true });
  const exam = new Exam('exam', seeded(seed), conditions, town, { minutes, hazards });
  const traffic = new Traffic(seeded(seed + 1), startIn(town), gripOf(conditions), 14, town, hazards, conditions);
  // This driver does not know what to do when a siren comes; other tests look at that.
  (traffic as unknown as { untilEmergency: number }).untilEmergency = Infinity;
  const people = new Pedestrians(seeded(seed + 2), town, 0, seed, town.start, 'light');
  const sent: { car: TrafficCar; far: number; hidden: boolean }[] = [];
  let me: CarState = startIn(town);
  const planner = new SituationPlanner(town, minutes, seeded(seed + 7), {
    send(...wanted) {
      const car = traffic.send(...wanted);
      if (car) sent.push({ car, far: Math.hypot(car.x - me.x, car.z - me.z), hidden: isHidden(town, me, car) });
      return car;
    },
    withdraw: (car) => { traffic.withdraw(car); sent.pop(); }, people: () => people.people,
  }, gripOf(conditions), hazards);
  const usual = traffic.update.bind(traffic);
  let going = 0;
  traffic.update = (dt: number, time: number, player: Player | null, stop) => {
    if (player) {
      me = player.car;
      planner.update(dt, exam, me, traffic.cars);
      going = Math.max(going, planner.list.filter((s) => s.state === 'coming').length);
    }
    usual(dt, time, player, stop);
  };
  driveExam(exam, {}, traffic, people, conditions, minutes * 60 + 400, town, hazards);
  planner.close();
  return { list: planner.list, sent, going, faults: exam.faults.map((f) => f.id), time: exam.time };
}
