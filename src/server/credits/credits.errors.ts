export class CreditsLimitReachedError extends Error {
  public usageStatus: any;

  constructor(message: string = "Monthly credits limit reached.", usageStatus?: any) {
    super(message);
    this.name = "CreditsLimitReachedError";
    this.usageStatus = usageStatus;
  }
}

export class UnauthorizedError extends Error {
  constructor(message: string = "Unauthorized access.") {
    super(message);
    this.name = "UnauthorizedError";
  }
}
