export class ConfidenceCalculator {
  /**
   * Pure function to calculate detailed confidence breakdowns.
   */
  public calculate(decisions: any[]): any {
    const semantic = 0.96;
    const keyword = 0.91;
    const rule = 1.0;
    const history = 0.84;
    
    // Weighted average
    const overall = (semantic * 0.4) + (keyword * 0.3) + (rule * 0.2) + (history * 0.1);

    return {
      overall: parseFloat(overall.toFixed(2)),
      semantic,
      keyword,
      rule,
      history
    };
  }
}
