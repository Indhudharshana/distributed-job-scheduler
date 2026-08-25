import { describe, it, expect, vi } from 'vitest';
import React from 'react';
import { renderToString } from 'react-dom/server';
import { Card, Badge, Button } from '../../apps/web/src/components/ui/index.js';
import { StatCard } from '../../apps/web/src/components/ui/StatCard.js';
import { EmptyState } from '../../apps/web/src/components/ui/EmptyState.js';
import { JsonViewer } from '../../apps/web/src/components/ui/JsonViewer.js';

describe('Frontend UI Component Library (Server/DOM Render Tests)', () => {
  describe('Card Component', () => {
    it('should render title and children cleanly', () => {
      const html = renderToString(
        React.createElement(
          Card,
          { title: 'Queue Concurrency', subtitle: 'Max workers' },
          React.createElement('span', null, '10 Workers Active'),
        ),
      );

      expect(html).toContain('Queue Concurrency');
      expect(html).toContain('Max workers');
      expect(html).toContain('10 Workers Active');
    });
  });

  describe('Badge Component', () => {
    it('should render distinct status badge variants with appropriate styling classes', () => {
      const htmlSuccess = renderToString(React.createElement(Badge, { variant: 'success' }, 'COMPLETED'));
      const htmlDanger = renderToString(React.createElement(Badge, { variant: 'danger' }, 'FAILED'));
      const htmlPurple = renderToString(React.createElement(Badge, { variant: 'purple' }, 'DEAD_LETTER'));

      expect(htmlSuccess).toContain('COMPLETED');
      expect(htmlSuccess).toContain('text-emerald-400');

      expect(htmlDanger).toContain('FAILED');
      expect(htmlDanger).toContain('text-rose-400');

      expect(htmlPurple).toContain('DEAD_LETTER');
      expect(htmlPurple).toContain('text-purple-400');
    });
  });

  describe('Button Component', () => {
    it('should render primary and danger button variants', () => {
      const htmlPrimary = renderToString(React.createElement(Button, { variant: 'primary' }, 'Submit Job'));
      const htmlDanger = renderToString(React.createElement(Button, { variant: 'danger' }, 'Cancel Job'));

      expect(htmlPrimary).toContain('Submit Job');
      expect(htmlPrimary).toContain('bg-blue-600');

      expect(htmlDanger).toContain('Cancel Job');
      expect(htmlDanger).toContain('bg-rose-600');
    });
  });

  describe('StatCard Component', () => {
    it('should display KPI metric value and subtitle', () => {
      const html = renderToString(
        React.createElement(StatCard, {
          title: 'Total Throughput',
          value: '450 /min',
          subtitle: 'Past 60 minutes window',
          variant: 'emerald',
        }),
      );

      expect(html).toContain('Total Throughput');
      expect(html).toContain('450 /min');
      expect(html).toContain('Past 60 minutes window');
    });
  });

  describe('EmptyState Component', () => {
    it('should render title, description, and action text', () => {
      const html = renderToString(
        React.createElement(EmptyState, {
          title: 'Zero Poison Pill Jobs',
          description: 'All jobs are executing cleanly.',
          actionText: 'Refresh DLQ',
          onAction: () => {},
        }),
      );

      expect(html).toContain('Zero Poison Pill Jobs');
      expect(html).toContain('All jobs are executing cleanly.');
      expect(html).toContain('Refresh DLQ');
    });
  });

  describe('JsonViewer Component', () => {
    it('should format raw JSON payload with indentation and copy action', () => {
      const mockPayload = { accountId: 'acc_123', amount: 500 };
      const html = renderToString(
        React.createElement(JsonViewer, {
          title: 'Job Input Payload',
          data: mockPayload,
        }),
      );

      expect(html).toContain('Job Input Payload');
      expect(html).toContain('&quot;accountId&quot;: &quot;acc_123&quot;');
      expect(html).toContain('500');
    });
  });
});
