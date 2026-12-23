import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { PrimaryButton, SecondaryButton } from '@/components/buttons/Buttons';
import { PlanCard } from '@/features/maintenance/MyPlan';
import { useCare, useWords } from '@/features/maintenance/api';
import { ScreenContainer, ScrollContainer } from '@/components/layout/Containers';
import { Entrance } from '@/components/motion/Entrance';
import { appRoutes } from '@/constants/routes';
import { HomeEnergyViewer } from '@/features/my-home/MyHomeScreen';
import { durations, spacing } from '@/theme';

import { ContactSupportBanner } from '../components/ContactSupportBanner';
import { HomeHeader } from '../components/HomeHeader';
import { HowItWorks } from '../components/HowItWorks';
import { ServiceCatalogue } from '../components/ServiceCatalogue';
import { ServiceBenefits } from '../components/ServiceBenefits';
import { ServiceInformation } from '../components/ServiceInformation';

export function HomeScreen() {
  const { t } = useTranslation();
  const { data } = useCare();
  const { say } = useWords();
  return (
    <ScreenContainer edges={['top', 'left', 'right']}>
      <ScrollContainer contentContainerStyle={styles.content}>
        <Entrance variant="fade"><HomeHeader /></Entrance>
        <HomeEnergyViewer embedded care={data} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
          <PrimaryButton style={styles.action} label={say('Book Cleaning', 'ക്ലീനിങ് ബുക്ക് ചെയ്യുക')}
            onPress={() => router.navigate(appRoutes.booking)} />
          <SecondaryButton style={styles.action} label={t('serviceRequest.title')}
            onPress={() => router.navigate(appRoutes.serviceRequest)} />
        </View>
        <PlanCard data={data} />
        <Entrance variant="fade" delay={durations.sectionStagger}>
          <ServiceCatalogue renderFeatured={(service) => <ServiceBenefits benefits={service.benefits} />} />
        </Entrance>
        <Entrance variant="fade" delay={3 * durations.sectionStagger}><HowItWorks /></Entrance>
        <Entrance variant="fade" delay={3 * durations.sectionStagger}><ServiceInformation /></Entrance>
        <Entrance variant="fade" delay={3 * durations.sectionStagger}><ContactSupportBanner /></Entrance>
      </ScrollContainer>
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  action: { flexGrow: 1, flexBasis: 135, paddingHorizontal: spacing.sm },
  content: { gap: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xxl },
});
