export interface RuleReport {
  hasViolations: boolean;
  warnings: string[];
}

export type NextFunction = () => Promise<void>;

export interface RulePlugin {
  id: string;
  priority: number;
  execute(data: any, context: any, report: RuleReport, next: NextFunction): Promise<void>;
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
    
    // Build the middleware pipeline
    let index = -1;
    const dispatch = async (i: number): Promise<void> => {
      if (i <= index) throw new Error('next() called multiple times');
      index = i;
      
      const plugin = this.plugins[i];
      if (plugin) {
        // Pass dispatch(i + 1) as the next function
        await plugin.execute(data, context, report, dispatch.bind(null, i + 1));
      }
    };

    // Trigger the pipeline
    await dispatch(0);
    
    return { data, report };
  }
}

// ==========================================
// Example Rules (Usually defined separately)
// ==========================================

export class MaxDensityRule implements RulePlugin {
  id = 'MaxDensityRule';
  priority = 100;
  
  async execute(data: any, context: any, report: RuleReport, next: NextFunction): Promise<void> {
    if (data && data.density === 'too_high') { // Mock check
       report.hasViolations = true;
       report.warnings.push('Motion density exceeds safety limits. Maximum allowed is 10 highlights per second.');
    }
    await next();
  }
}

export class SafeAreaRule implements RulePlugin {
  id = 'SafeAreaRule';
  priority = 90;
  
  async execute(data: any, context: any, report: RuleReport, next: NextFunction): Promise<void> {
    if (data && data.outOfBounds) {
       report.hasViolations = true;
       report.warnings.push('Element placed outside of Safe Area.');
    }
    await next();
  }
}

export class AssetExistsRule implements RulePlugin {
  id = 'AssetExistsRule';
  priority = 80;
  
  async execute(data: any, context: any, report: RuleReport, next: NextFunction): Promise<void> {
    if (data && data.missingAsset) {
       report.hasViolations = true;
       report.warnings.push('Requested asset does not exist in library.');
    }
    await next();
  }
}
