import { buildGraph, type FlowGraph } from "./graph";
import { buildBusinessObject, type BusinessObject, type PoolLookup } from "./model";
import { runRules } from "./rules";
import type { Finding } from "./rules/rule";
import type { SourceFile } from "./source";

export interface Analysis {
  bo: BusinessObject;
  findings: Finding[];
  graph: FlowGraph;
}

/** Parses a BDEF, links its behavior pools through `lookup`, and runs the rules. Pure: no I/O. */
export function analyze(bdef: SourceFile, lookup: PoolLookup): Analysis {
  const bo = buildBusinessObject(bdef, lookup);
  return { bo, findings: runRules(bo), graph: buildGraph(bo) };
}

/** What a flow map view needs: the graph and the findings to mark on it. */
export interface FlowMapResult {
  graph: FlowGraph;
  findings: Finding[];
}
