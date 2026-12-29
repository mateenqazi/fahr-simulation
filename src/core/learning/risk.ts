import { exitsOf, nameAtEnd, turnInto, type Node, type Point, type Town } from '../town';
import { junctionSession } from '../session';
import { resolveRoute } from '../routing';

export interface History extends Point {
  total: number; cycles: number; walkers: number; turns: number; dark: number; wet: number;
  [year: number]: number;
}
export interface Site { history: History; node: Node; name: string }

export function sites(town: Town, rows: History[]): Site[] {
  const nodes = new Map(town.network.nodes.map(n => [n.x + ',' + n.z, n]));
  return rows.flatMap(history => {
    const node = nodes.get(history.x + ',' + history.z);
    if (!node || node.arms.length < 3) return [];
    const streets = [...new Set(node.arms.map(a => nameAtEnd(a.in)).filter(Boolean))];
    return [{ history, node, name: streets.join(' / ') || 'Junction ' + node.id }];
  });
}

export function approach(town: Town, site: Site) {
  const links = site.node.arms.map(a => a.in).filter(l => !l.closed && l.path.length > l.from.reach + l.to.reach + 15);
  for (const link of links.sort((a,b) => b.path.length - a.path.length)) {
    const priority = (exit: typeof link) => Number(turnInto(link,exit) === (site.history.cycles ? 'right' : 'left'));
    for (const exit of exitsOf(link).sort((a,b) => priority(b) - priority(a))) {
      const session = junctionSession(town, link, exit, site.name);
      if (!session?.route) continue;
      const result = resolveRoute(town,session.route);
      if (!result.problems.length && result.links[0] === link && result.links[1] === exit) return session;
    }
  }
  return null;
}
