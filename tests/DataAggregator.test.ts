import { describe, it, expect, beforeEach } from "vitest";
import { uintCV, stringAsciiCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 100;
const ERR_INVALID_REGION = 101;
const ERR_INVALID_METRIC_TYPE = 102;
const ERR_INVALID_VALUE = 103;
const ERR_INVALID_AGGREGATION_TYPE = 104;
const ERR_DIVISION_BY_ZERO = 105;
const ERR_METRIC_NOT_FOUND = 106;
const ERR_INVALID_TIMESTAMP = 107;
const ERR_AGGREGATION_ALREADY_EXISTS = 108;
const ERR_INVALID_WEIGHT = 109;
const ERR_INVALID_THRESHOLD = 110;
const ERR_OVERFLOW = 111;
const ERR_INVALID_REGION_LENGTH = 112;
const ERR_INVALID_METRIC_LENGTH = 113;
const ERR_INVALID_PERCENTILE = 114;
const ERR_INVALID_CATEGORY = 115;
const ERR_INVALID_UPDATE_PARAM = 116;
const ERR_MAX_REGIONS_EXCEEDED = 117;
const ERR_INVALID_STATUS = 118;
const ERR_AUTHORITY_NOT_VERIFIED = 119;

interface RegionalMetric {
  totalValue: number;
  submissionCount: number;
  lastUpdate: number;
  weightedSum: number;
  weightCount: number;
}

interface GlobalTotal {
  totalValue: number;
  submissionCount: number;
  lastUpdate: number;
  minValue: number;
  maxValue: number;
}

interface Aggregation {
  aggType: string;
  threshold: number;
  timestamp: number;
  creator: string;
  status: boolean;
}

interface AggregationMetric {
  value: number;
  count: number;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class DataAggregatorMock {
  state: {
    nextAggregationId: number;
    maxRegions: number;
    aggregationFee: number;
    authorityContract: string | null;
    globalStatus: boolean;
    regionalMetrics: Map<string, RegionalMetric>;
    globalTotals: Map<string, GlobalTotal>;
    aggregations: Map<number, Aggregation>;
    aggregationMetrics: Map<string, AggregationMetric>;
    regionsByCategory: Map<string, string[]>;
  } = {
    nextAggregationId: 0,
    maxRegions: 500,
    aggregationFee: 500,
    authorityContract: null,
    globalStatus: true,
    regionalMetrics: new Map(),
    globalTotals: new Map(),
    aggregations: new Map(),
    aggregationMetrics: new Map(),
    regionsByCategory: new Map(),
  };
  blockHeight: number = 0;
  caller: string = "ST1TEST";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      nextAggregationId: 0,
      maxRegions: 500,
      aggregationFee: 500,
      authorityContract: null,
      globalStatus: true,
      regionalMetrics: new Map(),
      globalTotals: new Map(),
      aggregations: new Map(),
      aggregationMetrics: new Map(),
      regionsByCategory: new Map(),
    };
    this.blockHeight = 0;
    this.caller = "ST1TEST";
    this.stxTransfers = [];
  }

  setAuthorityContract(contractPrincipal: string): Result<boolean> {
    if (contractPrincipal === "SP000000000000000000002Q6VF78") {
      return { ok: false, value: false };
    }
    if (this.state.authorityContract !== null) {
      return { ok: false, value: false };
    }
    this.state.authorityContract = contractPrincipal;
    return { ok: true, value: true };
  }

  setMaxRegions(newMax: number): Result<boolean> {
    if (newMax <= 0) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.maxRegions = newMax;
    return { ok: true, value: true };
  }

  setAggregationFee(newFee: number): Result<boolean> {
    if (newFee < 0) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.aggregationFee = newFee;
    return { ok: true, value: true };
  }

  toggleGlobalStatus(): Result<boolean> {
    if (!this.state.authorityContract) return { ok: false, value: false };
    this.state.globalStatus = !this.state.globalStatus;
    return { ok: true, value: this.state.globalStatus };
  }

  addMetric(region: string, metricType: string, value: number, weight: number): Result<boolean> {
    if (!this.state.globalStatus) return { ok: false, value: false };
    if (!region || region.length > 50) return { ok: false, value: false };
    if (!metricType || metricType.length > 30) return { ok: false, value: false };
    if (value <= 0) return { ok: false, value: false };
    if (weight <= 0) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };

    this.stxTransfers.push({ amount: this.state.aggregationFee, from: this.caller, to: this.state.authorityContract });

    const regKey = `${region}-${metricType}`;
    const currentReg = this.state.regionalMetrics.get(regKey) || { totalValue: 0, submissionCount: 0, lastUpdate: 0, weightedSum: 0, weightCount: 0 };
    const newRegTotal = currentReg.totalValue + value;
    const newRegCount = currentReg.submissionCount + 1;
    const newWeightedSum = currentReg.weightedSum + value * weight;
    const newWeightCount = currentReg.weightCount + weight;
    this.state.regionalMetrics.set(regKey, { totalValue: newRegTotal, submissionCount: newRegCount, lastUpdate: this.blockHeight, weightedSum: newWeightedSum, weightCount: newWeightCount });

    const currentGlob = this.state.globalTotals.get(metricType) || { totalValue: 0, submissionCount: 0, lastUpdate: 0, minValue: 999999999, maxValue: 0 };
    const newGlobTotal = currentGlob.totalValue + value;
    const newGlobCount = currentGlob.submissionCount + 1;
    const newMin = Math.min(value, currentGlob.minValue);
    const newMax = Math.max(value, currentGlob.maxValue);
    this.state.globalTotals.set(metricType, { totalValue: newGlobTotal, submissionCount: newGlobCount, lastUpdate: this.blockHeight, minValue: newMin, maxValue: newMax });

    return { ok: true, value: true };
  }

  createAggregation(aggType: string, threshold: number): Result<number> {
    if (this.state.nextAggregationId >= this.state.maxRegions) return { ok: false, value: ERR_MAX_REGIONS_EXCEEDED };
    if (!["average", "sum", "weighted"].includes(aggType)) return { ok: false, value: ERR_INVALID_AGGREGATION_TYPE };
    if (threshold > 100) return { ok: false, value: ERR_INVALID_THRESHOLD };
    if (!this.state.authorityContract) return { ok: false, value: ERR_AUTHORITY_NOT_VERIFIED };

    const id = this.state.nextAggregationId;
    this.state.aggregations.set(id, { aggType, threshold, timestamp: this.blockHeight, creator: this.caller, status: true });
    this.state.nextAggregationId++;
    return { ok: true, value: id };
  }

  updateAggregationMetric(aggId: number, metricType: string, value: number): Result<boolean> {
    const agg = this.state.aggregations.get(aggId);
    if (!agg) return { ok: false, value: false };
    if (agg.creator !== this.caller) return { ok: false, value: false };
    if (!metricType || metricType.length > 30) return { ok: false, value: false };
    if (value <= 0) return { ok: false, value: false };

    const metKey = `${aggId}-${metricType}`;
    const currentMet = this.state.aggregationMetrics.get(metKey) || { value: 0, count: 0 };
    const newValue = currentMet.value + value;
    const newCount = currentMet.count + 1;
    this.state.aggregationMetrics.set(metKey, { value: newValue, count: newCount });
    return { ok: true, value: true };
  }

  addRegionToCategory(category: string, region: string): Result<boolean> {
    if (!category || category.length > 50) return { ok: false, value: false };
    if (!region || region.length > 50) return { ok: false, value: false };
    if (!this.state.authorityContract) return { ok: false, value: false };

    const currentRegions = this.state.regionsByCategory.get(category) || [];
    if (currentRegions.length >= 100) return { ok: false, value: false };
    currentRegions.push(region);
    this.state.regionsByCategory.set(category, currentRegions);
    return { ok: true, value: true };
  }

  calculateRegionalAverage(region: string, metricType: string): Result<number> {
    const regKey = `${region}-${metricType}`;
    const reg = this.state.regionalMetrics.get(regKey);
    if (!reg) return { ok: false, value: ERR_METRIC_NOT_FOUND };
    if (reg.submissionCount === 0) return { ok: false, value: ERR_DIVISION_BY_ZERO };
    return { ok: true, value: Math.floor(reg.totalValue / reg.submissionCount) };
  }

  calculateGlobalRange(metricType: string): Result<{ min: number; max: number }> {
    const glob = this.state.globalTotals.get(metricType);
    if (!glob) return { ok: false, value: ERR_METRIC_NOT_FOUND };
    return { ok: true, value: { min: glob.minValue, max: glob.maxValue } };
  }

  getAggregationCount(): Result<number> {
    return { ok: true, value: this.state.nextAggregationId };
  }
}

describe("DataAggregator", () => {
  let contract: DataAggregatorMock;

  beforeEach(() => {
    contract = new DataAggregatorMock();
    contract.reset();
  });

  it("adds metric successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.addMetric("Region1", "test-score", 85, 1);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.stxTransfers).toEqual([{ amount: 500, from: "ST1TEST", to: "ST2TEST" }]);
  });

  it("rejects add metric without authority", () => {
    const result = contract.addMetric("Region1", "test-score", 85, 1);
    expect(result.ok).toBe(false);
  });

  it("creates aggregation successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.createAggregation("average", 50);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
  });

  it("updates aggregation metric successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.createAggregation("average", 50);
    const result = contract.updateAggregationMetric(0, "test-score", 85);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
  });

  it("adds region to category successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.addRegionToCategory("Category1", "Region1");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
  });

  it("calculates regional average correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addMetric("Region1", "test-score", 85, 1);
    contract.addMetric("Region1", "test-score", 90, 1);
    const result = contract.calculateRegionalAverage("Region1", "test-score");
    expect(result.ok).toBe(true);
    expect(result.value).toBe(87);
  });

  it("calculates global range correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.addMetric("Region1", "test-score", 85, 1);
    contract.addMetric("Region2", "test-score", 95, 1);
    const result = contract.calculateGlobalRange("test-score");
    expect(result.ok).toBe(true);
    expect(result.value).toEqual({ min: 85, max: 95 });
  });

  it("toggles global status successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.toggleGlobalStatus();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(false);
  });

  it("sets aggregation fee successfully", () => {
    contract.setAuthorityContract("ST2TEST");
    const result = contract.setAggregationFee(1000);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(true);
    expect(contract.state.aggregationFee).toBe(1000);
  });

  it("gets aggregation count correctly", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.createAggregation("average", 50);
    contract.createAggregation("sum", 60);
    const result = contract.getAggregationCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });

  it("rejects invalid region length", () => {
    contract.setAuthorityContract("ST2TEST");
    const longRegion = "a".repeat(51);
    const result = contract.addMetric(longRegion, "test-score", 85, 1);
    expect(result.ok).toBe(false);
  });

  it("rejects invalid metric type", () => {
    contract.setAuthorityContract("ST2TEST");
    const longMetric = "a".repeat(31);
    const result = contract.addMetric("Region1", longMetric, 85, 1);
    expect(result.ok).toBe(false);
  });

  it("rejects max regions exceeded", () => {
    contract.setAuthorityContract("ST2TEST");
    contract.state.maxRegions = 1;
    contract.createAggregation("average", 50);
    const result = contract.createAggregation("sum", 60);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_MAX_REGIONS_EXCEEDED);
  });
});