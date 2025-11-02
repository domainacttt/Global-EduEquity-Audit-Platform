// AuditReporter.test.ts

import { describe, it, expect, beforeEach } from "vitest";
import {
  stringUtf8CV,
  stringAsciiCV,
  uintCV,
  someCV,
  noneCV,
} from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 300;
const ERR_INSUFFICIENT_DATA = 311;
const ERR_AGGREGATOR_NOT_SET = 309;

interface Report {
  title: string;
  description: string;
  region: string | null;
  metricType: string;
  category: string | null;
  threshold: number;
  actualValue: number;
  status: string;
  timestamp: number;
  creator: string;
  verified: boolean;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class AuditReporterMock {
  state: {
    aggregatorContract: string | null;
    reportFee: number;
    minSubmissionsPerReport: number;
    nextReportId: number;
    reports: Map<number, Report>;
    reportNonce: Map<string, number>;
  } = {
    aggregatorContract: null,
    reportFee: 200,
    minSubmissionsPerReport: 5,
    nextReportId: 0,
    reports: new Map(),
    reportNonce: new Map(),
  };
  blockHeight: number = 200;
  caller: string = "ST1REPORTER";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];
  aggregatorMock: {
    calculateRegionalAverage: (
      region: string,
      metric: string
    ) => Result<number>;
    calculateGlobalTotal: (metric: string) => Result<number>;
    getRegionalMetric: (
      region: string,
      metric: string
    ) => { submissionCount: number } | null;
    getGlobalTotal: (metric: string) => { submissionCount: number } | null;
  };

  constructor() {
    this.reset();
    this.aggregatorMock = {
      calculateRegionalAverage: () => ({ ok: true, value: 85 }),
      calculateGlobalTotal: () => ({ ok: true, value: 88 }),
      getRegionalMetric: () => ({ submissionCount: 10 }),
      getGlobalTotal: () => ({ submissionCount: 50 }),
    };
  }

  reset() {
    this.state = {
      aggregatorContract: null,
      reportFee: 200,
      minSubmissionsPerReport: 5,
      nextReportId: 0,
      reports: new Map(),
      reportNonce: new Map(),
    };
    this.blockHeight = 200;
    this.caller = "ST1REPORTER";
    this.stxTransfers = [];
  }

  setAggregatorContract(contract: string): Result<boolean> {
    if (this.state.aggregatorContract !== null)
      return { ok: false, value: false };
    this.state.aggregatorContract = contract;
    return { ok: true, value: true };
  }

  setReportFee(fee: number): Result<boolean> {
    if (!this.state.aggregatorContract) return { ok: false, value: false };
    if (this.caller !== this.state.aggregatorContract)
      return { ok: false, value: false };
    this.state.reportFee = fee;
    return { ok: true, value: true };
  }

  createReport(
    title: string,
    description: string,
    region: string | null,
    metricType: string,
    category: string | null,
    threshold: number
  ): Result<number> {
    if (!title || title.length > 120) return { ok: false, value: false };
    if (description.length > 500) return { ok: false, value: false };
    if (region && (region.length === 0 || region.length > 50))
      return { ok: false, value: false };
    if (!metricType || metricType.length === 0 || metricType.length > 30)
      return { ok: false, value: false };
    if (category && (category.length === 0 || category.length > 50))
      return { ok: false, value: false };
    if (threshold > 1000) return { ok: false, value: false };
    if (!this.state.aggregatorContract)
      return { ok: false, value: ERR_AGGREGATOR_NOT_SET };

    this.stxTransfers.push({
      amount: this.state.reportFee,
      from: this.caller,
      to: this.state.aggregatorContract,
    });

    const avgResult = region
      ? this.aggregatorMock.calculateRegionalAverage(region, metricType)
      : this.aggregatorMock.calculateGlobalTotal(metricType);

    if (!avgResult.ok) return { ok: false, value: ERR_INSUFFICIENT_DATA };

    const count = region
      ? this.aggregatorMock.getRegionalMetric(region, metricType)
          ?.submissionCount || 0
      : this.aggregatorMock.getGlobalTotal(metricType)?.submissionCount || 0;

    if (count < this.state.minSubmissionsPerReport)
      return { ok: false, value: ERR_INSUFFICIENT_DATA };

    const id = this.state.nextReportId;
    const status = avgResult.value >= threshold ? "passed" : "failed";
    this.state.reports.set(id, {
      title,
      description,
      region,
      metricType,
      category,
      threshold,
      actualValue: avgResult.value,
      status,
      timestamp: this.blockHeight,
      creator: this.caller,
      verified: true,
    });
    this.state.reportNonce.set(
      this.caller,
      (this.state.reportNonce.get(this.caller) || 0) + 1
    );
    this.state.nextReportId++;
    return { ok: true, value: id };
  }

  getReportCount(): Result<number> {
    return { ok: true, value: this.state.nextReportId };
  }
}

describe("AuditReporter", () => {
  let contract: AuditReporterMock;

  beforeEach(() => {
    contract = new AuditReporterMock();
    contract.reset();
  });

  it("sets aggregator contract", () => {
    const result = contract.setAggregatorContract("ST2AGG");
    expect(result.ok).toBe(true);
    expect(contract.state.aggregatorContract).toBe("ST2AGG");
  });

  it("creates regional report successfully", () => {
    contract.setAggregatorContract("ST2AGG");
    const result = contract.createReport(
      "Low Test Scores in UrbanA",
      "Average below threshold for 3 months",
      "UrbanA",
      "test-score",
      "urban",
      90
    );
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    expect(contract.stxTransfers).toEqual([
      { amount: 200, from: "ST1REPORTER", to: "ST2AGG" },
    ]);
    const report = contract.state.reports.get(0);
    expect(report?.status).toBe("failed");
    expect(report?.actualValue).toBe(85);
  });

  it("rejects report with insufficient data", () => {
    contract.setAggregatorContract("ST2AGG");
    contract.aggregatorMock.getRegionalMetric = () => ({ submissionCount: 2 });
    const result = contract.createReport(
      "Test",
      "desc",
      "LowData",
      "test-score",
      null,
      80
    );
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_INSUFFICIENT_DATA);
  });

  it("enforces report fee", () => {
    contract.setAggregatorContract("ST2AGG");
    contract.caller = "ST2AGG";
    contract.setReportFee(500);
    contract.caller = "ST1REPORTER";
    contract.createReport("Test", "desc", "Region1", "test-score", null, 80);
    expect(contract.stxTransfers[0].amount).toBe(500);
  });

  it("returns report count", () => {
    contract.setAggregatorContract("ST2AGG");
    contract.createReport("R1", "d", "A", "m", null, 80);
    contract.createReport("R2", "d", "B", "m", null, 80);
    const result = contract.getReportCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });
});
