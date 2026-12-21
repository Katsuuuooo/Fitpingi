import type { TrainingWidgetProps } from '@/domain/widgets/widgetSnapshots';

const FitpingiTrainingWidgetStub = {
  updateSnapshot(_props: TrainingWidgetProps): void {
    // No-op on non-native platforms (web / headless tests).
  },
  reload(): void {
    // No-op on non-native platforms.
  },
};

export default FitpingiTrainingWidgetStub;
