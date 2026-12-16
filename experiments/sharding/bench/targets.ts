import type { PartMap } from "../src/parts";
import type { Company } from "./companies";
import type { Target } from "./run-clients";

/** Each company is asked as often as its share of the tasks. */
export function targetsOf(companies: Company[], map: PartMap, groupOf: (company: Company) => string = () => "all"): Target[] {
  return companies.map((company) => {
    const parts = company.projects.map((_, project) => company.partOf(project));
    return {
      company: company.id,
      weight: company.tasks,
      group: groupOf(company),
      parts,
      shards: parts.map((part) => map.shardOf(part)),
    };
  });
}

/** The shard of a company's project, by the map. */
export const placedBy = (map: PartMap) => (company: Company, project: number) => map.shardOf(company.partOf(project));
