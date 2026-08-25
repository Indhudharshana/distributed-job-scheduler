import parser from 'cron-parser';

/**
 * Validates whether a string is a syntactically valid cron expression
 */
export function isValidCronExpression(expression: string): boolean {
  try {
    parser.parseExpression(expression);
    return true;
  } catch {
    return false;
  }
}

/**
 * Compute the next execution timestamp according to the cron schedule and timezone
 */
export function getNextCronExecution(expression: string, timezone = 'UTC', currentDate = new Date()): Date {
  const interval = parser.parseExpression(expression, {
    currentDate,
    tz: timezone,
  });
  return interval.next().toDate();
}
