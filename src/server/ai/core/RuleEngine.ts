export interface RuleReport {
  hasViolations: boolean;
  warnings: string[];
}

export interface RulePlugin {
  id: string;
  priority: number;
  execute(data: any, context: any): Promise<RuleReport>;
}

export interface IRuleEngine {
  runRules(data: any, context: any): Promise<{ data: any, report: RuleReport }>;
}

export class RuleEngine implements IRuleEngine {
  private plugins: RulePlugin[] = [];

  public registerPlugin(plugin: RulePlugin) {
    this.plugins.push(plugin);
    this.plugins.sort((a, b) => b.priority - a.priority);
  }

  public async runRules(data: any, context: any): Promise<{ data: any, report: RuleReport }> {
    const report: RuleReport = { hasViolations: false, warnings: [] };
    
    for (const plugin of this.plugins) {
       const res = await plugin.execute(data, context);
       if (res.hasViolations) {
          report.hasViolations = true;
       }
       if (res.warnings && res.warnings.length > 0) {
          report.warnings.push(...res.warnings);
       }
    }
    
    return { data, report };
  }
}

// ==========================================
// Example Rules (Usually defined separately)
// ==========================================

export class MaxDensityRule implements RulePlugin {
  id = 'MaxDensityRule';
  priority = 100;
  
  async execute(data: any, context: any): Promise<RuleReport> {
    const report: RuleReport = { hasViolations: false, warnings: [] };
    if (data && data.density === 'too_high') { // Mock check
       report.hasViolations = true;
       report.warnings.push('Motion density exceeds safety limits. Maximum allowed is 10 highlights per second.');
    }
    return report;
  }
}

export class SafeAreaRule implements RulePlugin {
  id = 'SafeAreaRule';
  priority = 90;
  
  async execute(data: any, context: any): Promise<RuleReport> {
    const report: RuleReport = { hasViolations: false, warnings: [] };
    if (data && data.outOfBounds) {
       report.hasViolations = true;
       report.warnings.push('Element placed outside of Safe Area.');
    }
    return report;
  }
}

export class AssetExistsRule implements RulePlugin {
  id = 'AssetExistsRule';
  priority = 80;
  
  async execute(data: any, context: any): Promise<RuleReport> {
    const report: RuleReport = { hasViolations: false, warnings: [] };
    if (data && data.missingAsset) {
       report.hasViolations = true;
       report.warnings.push('Requested asset does not exist in library.');
    }
    return report;
  }
}
