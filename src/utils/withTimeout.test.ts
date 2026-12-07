import { withTimeout } from "./withTimeout";

describe("withTimeout", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("resolves with the value when the promise settles in time", async () => {
    await expect(withTimeout(Promise.resolve("ok"), 1000, "Slow")).resolves.toBe("ok");
  });

  it("passes through the original rejection", async () => {
    const failure = new Error("boom");
    await expect(withTimeout(Promise.reject(failure), 1000, "Slow")).rejects.toBe(failure);
  });

  it("rejects with the given message when the promise never settles", async () => {
    const pending = withTimeout(new Promise<never>(() => {}), 1000, "Took too long");
    jest.advanceTimersByTime(1000);
    await expect(pending).rejects.toThrow("Took too long");
  });
});
