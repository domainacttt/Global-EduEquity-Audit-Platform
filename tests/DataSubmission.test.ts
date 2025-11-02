// DataSubmission.test.ts

import { describe, it, expect, beforeEach } from "vitest";
import { buffCV, uintCV, stringAsciiCV } from "@stacks/transactions";

const ERR_NOT_AUTHORIZED = 200;
const ERR_INVALID_HASH = 201;
const ERR_SUBMISSION_EXISTS = 204;
const ERR_VALUE_OUT_OF_BOUNDS = 212;
const ERR_WEIGHT_OUT_OF_BOUNDS = 213;
const ERR_SUBMISSION_CLOSED = 207;
const ERR_AGGREGATOR_NOT_SET = 215;

interface Submission {
  region: string;
  metricType: string;
  dataHash: Buffer;
  value: number;
  weight: number;
  timestamp: number;
  submitter: string;
  verified: boolean;
}

interface Result<T> {
  ok: boolean;
  value: T;
}

class DataSubmissionMock {
  state: {
    aggregatorContract: string | null;
    submissionFee: number;
    submissionEnabled: boolean;
    maxSubmissionsPerRegion: number;
    submissions: Map<number, Submission>;
    submissionNonce: Map<string, number>;
    nextSubmissionId: number;
  } = {
    aggregatorContract: null,
    submissionFee: 100,
    submissionEnabled: true,
    maxSubmissionsPerRegion: 1000,
    submissions: new Map(),
    submissionNonce: new Map(),
    nextSubmissionId: 0,
  };
  blockHeight: number = 100;
  caller: string = "ST1SUBMITTER";
  stxTransfers: Array<{ amount: number; from: string; to: string | null }> = [];
  aggregatorAddMetricCalled: boolean = false;

  constructor() {
    this.reset();
  }

  reset() {
    this.state = {
      aggregatorContract: null,
      submissionFee: 100,
      submissionEnabled: true,
      maxSubmissionsPerRegion: 1000,
      submissions: new Map(),
      submissionNonce: new Map(),
      nextSubmissionId: 0,
    };
    this.blockHeight = 100;
    this.caller = "ST1SUBMITTER";
    this.stxTransfers = [];
    this.aggregatorAddMetricCalled = false;
  }

  setAggregatorContract(contract: string): Result<boolean> {
    if (this.state.aggregatorContract !== null)
      return { ok: false, value: false };
    if (contract === this.caller) return { ok: false, value: false };
    this.state.aggregatorContract = contract;
    return { ok: true, value: true };
  }

  setSubmissionFee(fee: number): Result<boolean> {
    if (!this.state.aggregatorContract) return { ok: false, value: false };
    if (this.caller !== this.state.aggregatorContract)
      return { ok: false, value: false };
    this.state.submissionFee = fee;
    return { ok: true, value: true };
  }

  toggleSubmissionEnabled(): Result<boolean> {
    if (!this.state.aggregatorContract) return { ok: false, value: false };
    if (this.caller !== this.state.aggregatorContract)
      return { ok: false, value: false };
    this.state.submissionEnabled = !this.state.submissionEnabled;
    return { ok: true, value: this.state.submissionEnabled };
  }

  submitData(
    region: string,
    metricType: string,
    dataHash: Buffer,
    value: number,
    weight: number
  ): Result<number> {
    if (!this.state.submissionEnabled)
      return { ok: false, value: ERR_SUBMISSION_CLOSED };
    if (!region || region.length > 50 || region.length === 0)
      return { ok: false, value: false };
    if (!metricType || metricType.length > 30 || metricType.length === 0)
      return { ok: false, value: false };
    if (!dataHash || dataHash.length === 0)
      return { ok: false, value: ERR_INVALID_HASH };
    if (value < 0 || value > 1000)
      return { ok: false, value: ERR_VALUE_OUT_OF_BOUNDS };
    if (weight <= 0 || weight > 100)
      return { ok: false, value: ERR_WEIGHT_OUT_OF_BOUNDS };
    if (!this.state.aggregatorContract)
      return { ok: false, value: ERR_AGGREGATOR_NOT_SET };

    const nonceKey = `${region}-${metricType}`;
    const currentNonce = this.state.submissionNonce.get(nonceKey) || 0;
    if (currentNonce >= this.state.maxSubmissionsPerRegion)
      return { ok: false, value: ERR_SUBMISSION_EXISTS };

    this.stxTransfers.push({
      amount: this.state.submissionFee,
      from: this.caller,
      to: this.state.aggregatorContract,
    });
    this.aggregatorAddMetricCalled = true;

    const id = this.state.nextSubmissionId;
    this.state.submissions.set(id, {
      region,
      metricType,
      dataHash,
      value,
      weight,
      timestamp: this.blockHeight,
      submitter: this.caller,
      verified: true,
    });
    this.state.submissionNonce.set(nonceKey, currentNonce + 1);
    this.state.nextSubmissionId++;

    return { ok: true, value: id };
  }

  verifySubmission(
    submissionId: number,
    expectedHash: Buffer
  ): Result<boolean> {
    const sub = this.state.submissions.get(submissionId);
    if (!sub) return { ok: false, value: false };
    if (sub.verified) return { ok: false, value: ERR_SUBMISSION_CLOSED };
    if (!Buffer.equals(sub.dataHash, expectedHash))
      return { ok: false, value: false };
    this.state.submissions.set(submissionId, { ...sub, verified: true });
    return { ok: true, value: true };
  }

  getSubmissionCount(): Result<number> {
    return { ok: true, value: this.state.nextSubmissionId };
  }
}

describe("DataSubmission", () => {
  let contract: DataSubmissionMock;

  beforeEach(() => {
    contract = new DataSubmissionMock();
    contract.reset();
  });

  it("sets aggregator contract successfully", () => {
    const result = contract.setAggregatorContract("ST2AGGREGATOR");
    expect(result.ok).toBe(true);
    expect(contract.state.aggregatorContract).toBe("ST2AGGREGATOR");
  });

  it("rejects setting aggregator twice", () => {
    contract.setAggregatorContract("ST2AGGREGATOR");
    const result = contract.setAggregatorContract("ST3NEW");
    expect(result.ok).toBe(false);
  });

  it("submits data successfully", () => {
    contract.setAggregatorContract("ST2AGGREGATOR");
    const hash = Buffer.from("12345678901234567890123456789012", "hex");
    const result = contract.submitData("UrbanA", "test-score", hash, 92, 5);
    expect(result.ok).toBe(true);
    expect(result.value).toBe(0);
    expect(contract.stxTransfers).toEqual([
      { amount: 100, from: "ST1SUBMITTER", to: "ST2AGGREGATOR" },
    ]);
    expect(contract.aggregatorAddMetricCalled).toBe(true);
  });

  it("rejects submission when disabled", () => {
    contract.setAggregatorContract("ST2AGGREGATOR");
    contract.caller = "ST2AGGREGATOR";
    contract.toggleSubmissionEnabled();
    contract.caller = "ST1SUBMITTER";
    const hash = Buffer.from("12345678901234567890123456789012", "hex");
    const result = contract.submitData("UrbanA", "test-score", hash, 92, 5);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_SUBMISSION_CLOSED);
  });

  it("enforces value bounds", () => {
    contract.setAggregatorContract("ST2AGGREGATOR");
    const hash = Buffer.from("12345678901234567890123456789012", "hex");
    const result = contract.submitData("UrbanA", "test-score", hash, 1001, 5);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_VALUE_OUT_OF_BOUNDS);
  });

  it("enforces weight bounds", () => {
    contract.setAggregatorContract("ST2AGGREGATOR");
    const hash = Buffer.from("12345678901234567890123456789012", "hex");
    const result = contract.submitData("UrbanA", "test-score", hash, 92, 101);
    expect(result.ok).toBe(false);
    expect(result.value).toBe(ERR_WEIGHT_OUT_OF_BOUNDS);
  });

  it("rejects verification with wrong hash", () => {
    contract.setAggregatorContract("ST2AGGREGATOR");
    const hash = Buffer.from("12345678901234567890123456789012", "hex");
    const wrong = Buffer.from("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "hex");
    contract.submitData("UrbanA", "test-score", hash, 92, 5);
    const result = contract.verifySubmission(0, wrong);
    expect(result.ok).toBe(false);
  });

  it("returns submission count", () => {
    contract.setAggregatorContract("ST2AGGREGATOR");
    const hash = Buffer.from("12345678901234567890123456789012", "hex");
    contract.submitData("UrbanA", "test-score", hash, 92, 5);
    contract.submitData("UrbanB", "attendance", hash, 88, 3);
    const result = contract.getSubmissionCount();
    expect(result.ok).toBe(true);
    expect(result.value).toBe(2);
  });
});
