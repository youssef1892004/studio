export class RecommendationBuilder {
  /**
   * Pure function to pick recommended assets and animations based on the decision.
   */
  public build(decisions: any[]): any {
    // For simplicity, we analyze the first decision
    const decision = decisions[0];
    const target = decision?.target || '';

    let assets: any[] = [];
    let animations: any[] = [];

    if (target.includes('ناجح') || target.includes('نجاح') || target.includes('التميز')) {
      assets = [
        { asset: "Trophy", score: 0.96 },
        { asset: "Check_Green", score: 0.90 },
        { asset: "Star_Gold", score: 0.85 }
      ];
      animations = [
        { animation: "Pop", score: 0.95 },
        { animation: "Bounce", score: 0.80 }
      ];
    } else if (target.includes('مشكلة') || target.includes('غلط')) {
      assets = [
        { asset: "Warning_Icon", score: 0.95 },
        { asset: "Cross_Red", score: 0.91 }
      ];
      animations = [
        { animation: "Shake", score: 0.98 },
        { animation: "Glitch", score: 0.85 }
      ];
    } else if (target.includes('البيزنس') || target.includes('فلوس')) {
       assets = [
        { asset: "Chart_Up", score: 0.96 },
        { asset: "Coin", score: 0.90 }
       ];
       animations = [
        { animation: "Slide_Up", score: 0.92 }
       ];
    } else {
      assets = [{ asset: "Highlight_Overlay", score: 0.70 }];
      animations = [{ animation: "Fade_In", score: 0.80 }];
    }

    return {
      assets,
      animations,
      placement: {
        anchor: "subtitle",
        alignment: "center"
      }
    };
  }
}
