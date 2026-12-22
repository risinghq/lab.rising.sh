import { moduloShard, PARTS, PartMap } from "../../src/parts";
import { makeCompanies } from "../companies";
import { COMPANIES, TASKS } from "../settings";

/** What a ninth shard moves, with hash % shards and with a map of parts. Counted, not timed. */
export async function ninth() {
  const companies = makeCompanies({ count: COMPANIES, tasks: TASKS, seed: 3 });
  const modulo = moved(companies, (c) => moduloShard(c.id, 8), (c) => moduloShard(c.id, 9));
  const before = PartMap.even(8);
  const after = before.withNewShard();
  const mapped = moved(companies, (c) => before.shardOf(c.partOf(0)), (c) => after.shardOf(c.partOf(0)));
  const partsMoved = before.shards.filter((shard, part) => shard !== after.shardOf(part)).length;
  return {
    companies: COMPANIES,
    tasks: TASKS,
    modulo: { ...modulo, imbalance: imbalance(companies, 9, (c) => moduloShard(c.id, 9)) },
    partMap: {
      ...mapped,
      parts: PARTS,
      partsMoved,
      imbalance: imbalance(companies, 9, (c) => after.shardOf(c.partOf(0))),
    },
  };
}

type Place = (company: ReturnType<typeof makeCompanies>[number]) => number;

function moved(companies: ReturnType<typeof makeCompanies>, before: Place, after: Place) {
  const leaving = companies.filter((company) => before(company) !== after(company));
  const tasks = leaving.reduce((sum, company) => sum + company.tasks, 0);
  return {
    companiesMoved: leaving.length,
    companyShare: round(leaving.length / companies.length),
    taskShare: round(tasks / sum(companies)),
  };
}

/** The fullest shard's tasks against the mean. */
function imbalance(companies: ReturnType<typeof makeCompanies>, count: number, place: Place) {
  const held = new Array<number>(count).fill(0);
  for (const company of companies) held[place(company)]! += company.tasks;
  return round(Math.max(...held) / (sum(companies) / count));
}

const sum = (companies: ReturnType<typeof makeCompanies>) => companies.reduce((total, c) => total + c.tasks, 0);
const round = (value: number) => Number(value.toFixed(3));
