
// ForenSight AI - Digital Evidence Analysis Engine

function analyzeEvidence(content) {
  if (typeof content !== "string") {
    throw new Error("Evidence content must be text");
  }

  // Split evidence content into individual lines
  const lines = content
    .split(/\r?\n/)
    .map((text, index) => ({
      text: text.trim(),
      lineNumber: index + 1,
    }))
    .filter((line) => line.text.length > 0);

  // Analysis statistics
  const statistics = {
    totalEvents: lines.length,
    successfulLogins: 0,
    failedLogins: 0,
    unauthorizedAccess: 0,
    errorEvents: 0,
    otherEvents: 0,
  };

  const suspiciousEvents = [];
  const alerts = [];

  // Analyze each line
  lines.forEach((line) => {
    const text = line.text.toLowerCase();

    // Detect unauthorized access
    if (
      /\bunauthorized access\b/.test(text) ||
      /\baccess denied\b/.test(text) ||
      /\bpermission denied\b/.test(text)
    ) {
      statistics.unauthorizedAccess++;

      suspiciousEvents.push({
        lineNumber: line.lineNumber,
        type: "Unauthorized Access Indicator",
        severity: "High",
        description: line.text,
      });
    }

    // Detect failed login attempts
    else if (
      /\blogin failed\b/.test(text) ||
      /\bfailed login\b/.test(text) ||
      /\bauthentication failed\b/.test(text) ||
      /\binvalid password\b/.test(text)
    ) {
      statistics.failedLogins++;

      suspiciousEvents.push({
        lineNumber: line.lineNumber,
        type: "Failed Login",
        severity: "Medium",
        description: line.text,
      });
    }

    // Detect successful logins
    else if (
      /\blogin successful\b/.test(text) ||
      /\bsuccessful login\b/.test(text) ||
      /\bauthentication successful\b/.test(text)
    ) {
      statistics.successfulLogins++;
    }

    // Detect error events
    else if (
      /\berror\b/.test(text) ||
      /\bexception\b/.test(text) ||
      /\bcritical\b/.test(text)
    ) {
      statistics.errorEvents++;

      suspiciousEvents.push({
        lineNumber: line.lineNumber,
        type: "System Error",
        severity: "Low",
        description: line.text,
      });
    }

    // Other events
    else {
      statistics.otherEvents++;
    }
  });

  // Generate rule-based alerts
  if (statistics.failedLogins >= 3) {
    alerts.push({
      type: "Multiple Failed Login Attempts",
      severity: "Medium",
      message:
        "Three or more failed login events were detected. Further investigation is recommended.",
    });
  }

  if (statistics.unauthorizedAccess > 0) {
    alerts.push({
      type: "Unauthorized Access Indicator",
      severity: "High",
      message:
        "Potential unauthorized access indicators were detected.",
    });
  }

  if (statistics.errorEvents > 0) {
    alerts.push({
      type: "System Errors Detected",
      severity: "Low",
      message:
        "System error events were found in the evidence.",
    });
  }

  // Determine rule-based risk level
  let riskLevel = "Low";

  if (statistics.unauthorizedAccess > 0) {
    riskLevel = "High";
  } else if (statistics.failedLogins > 0) {
    riskLevel = "Medium";
  }

  // Return final analysis results
  return {
    analysisType: "Rule-Based Analysis",
    analyzedAt: new Date().toISOString(),
    statistics,
    suspiciousEvents,
    alerts,
    riskLevel,
  };
}

module.exports = analyzeEvidence;
