export class DecisionBuilder {
  /**
   * Pure function to transform validated insights into explicit AI decisions.
   */
  public build(insights: any[]): any[] {
    return insights.map((insight: any) => ({
      decisionId: `DEC_${insight.id}`,
      target: insight.type === 'visual_moment' ? 'ناجح' : 'Target_Unknown', // Mock
      reason: `Identified optimal placement for ${insight.keyword}`,
      insightRef: insight
    }));
  }
}
