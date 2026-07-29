import { ActivityIndicator, ScrollView, Text, View } from 'react-native';

import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAdminMetrics } from '@/hooks/useAdminMetrics';
import { useColors } from '@/theme/colors';

const Stat = ({ label, value }: { label: string; value: number | string }) => (
  <View className="mb-3 w-[31%] rounded-xl bg-muted p-3">
    <Text className="text-2xl font-bold text-foreground">{value}</Text>
    <Text className="text-xs text-muted-foreground">{label}</Text>
  </View>
);

// `color` is required (no hex default): callers pass a theme token from
// useColors so the bars flip correctly in dark mode.
const BarRow = ({ label, value, max, color }: { label: string; value: number; max: number; color: string }) => (
  <View className="mb-2.5">
    <View className="mb-1 flex-row justify-between">
      <Text numberOfLines={1} className="flex-1 text-sm text-foreground">
        {label}
      </Text>
      <Text className="ml-2 text-sm font-medium text-muted-foreground">{value}</Text>
    </View>
    <View className="h-2 w-full overflow-hidden rounded-full bg-muted">
      <View style={{ width: `${max > 0 ? Math.round((value / max) * 100) : 0}%`, backgroundColor: color }} className="h-full rounded-full" />
    </View>
  </View>
);

export default function AdminScreen() {
  const colors = useColors();
  const { overview, userGrowth, toolUsage, plans } = useAdminMetrics();

  const loading = overview.isLoading && userGrowth.isLoading && toolUsage.isLoading && plans.isLoading;
  if (loading) {
    return (
      <View className="flex-1 items-center justify-center bg-background">
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const ov = overview.data;
  const tools = (toolUsage.data ?? []).slice().sort((a, b) => b.count - a.count).slice(0, 8);
  const maxTool = Math.max(1, ...tools.map((t) => t.count));
  const planRows = plans.data ?? [];
  const maxPlan = Math.max(1, ...planRows.map((p) => p.users));

  const nothing = !ov && tools.length === 0 && planRows.length === 0;
  if (nothing) {
    return <EmptyState title="No analytics yet" subtitle="Metrics will appear once the analytics service reports data." />;
  }

  return (
    <ScrollView className="flex-1 bg-background" contentContainerClassName="px-4 pb-10 pt-4">
      {ov ? (
        <>
          <Text className="mb-3 text-lg font-bold text-foreground">Today</Text>
          <View className="flex-row flex-wrap justify-between">
            <Stat label="Signups" value={ov.signups} />
            <Stat label="Logins" value={ov.logins} />
            <Stat label="DAU" value={ov.dau} />
            <Stat label="Jobs created" value={ov.jobsCreated} />
            <Stat label="Completed" value={ov.jobsCompleted} />
            <Stat label="Failed" value={ov.jobsFailed} />
          </View>
        </>
      ) : null}

      {tools.length > 0 ? (
        <Card className="mt-2">
          <Text className="mb-3 text-base font-bold text-foreground">Top tools (30d)</Text>
          {tools.map((t) => (
            <BarRow key={t.toolType} label={t.toolType} value={t.count} max={maxTool} color={colors.primary} />
          ))}
        </Card>
      ) : null}

      {planRows.length > 0 ? (
        <Card className="mt-4">
          <Text className="mb-3 text-base font-bold text-foreground">Plan distribution</Text>
          {planRows.map((p) => (
            <BarRow key={p.planName} label={p.planName} value={p.users} max={maxPlan} color={colors.success} />
          ))}
        </Card>
      ) : null}
    </ScrollView>
  );
}
