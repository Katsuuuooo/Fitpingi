import type { NutritionWidgetProps } from '@/domain/widgets/widgetSnapshots';

const FitpingiNutritionWidgetStub = {
  updateSnapshot(_props: NutritionWidgetProps): void {
    // No-op on non-native platforms (web / headless tests).
  },
  reload(): void {
    // No-op on non-native platforms.
  },
};

export default FitpingiNutritionWidgetStub;
