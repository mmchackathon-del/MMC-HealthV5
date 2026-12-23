import { useMemo, useState } from 'react';
import {
  Accessibility,
  ArrowRight,
  Baby,
  Bell,
  Building2,
  Calendar,
  Compass,
  FileText,
  HelpCircle,
  Info,
  Layers,
  LayoutGrid,
  Mail,
  MessageSquare,
  PhoneCall,
  Pill,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import type { RoutePath } from '../utils/router';
import { PageHeader } from '../components/shared/PageHeader';
import { AppLink, Button, Emergency102Button } from '../components/ui/Button';
import { EmptyState } from '../components/ui/Feedback';

type ServiceCategoryId =
  | 'all'
  | 'discovery'
  | 'care'
  | 'wellness'
  | 'support';

interface ServiceCatalogItem {
  id: string;
  category: Exclude<ServiceCategoryId, 'all'>;
  route: RoutePath;
  icon: LucideIcon;
  titleEn: string;
  titleNe: string;
  descriptionEn: string;
  descriptionNe: string;
  actionEn: string;
  actionNe: string;
  access: 'open' | 'auth' | 'urgent';
  keywords: string;
}

export function ServicesPage() {
  const { language } = useApp();
  const { user, loading, roles, rolesResolved } = useAuth();
  const isNe = language === 'ne';

  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<ServiceCategoryId>('all');

  const isAdmin = !loading && rolesResolved && roles.includes('admin');
  const isDoctor = !loading && rolesResolved && roles.includes('doctor');

  const allServices = useMemo<ServiceCatalogItem[]>(() => {
    const items: ServiceCatalogItem[] = [
      {
        id: 'svc-emergency',
        category: 'discovery',
        route: '/emergency',
        icon: PhoneCall,
        titleEn: 'Emergency & SOS Center',
        titleNe: 'आपत्कालीन र SOS केन्द्र',
        descriptionEn:
          'Direct Nepal 102 ambulance dispatch, verified emergency helplines, browser GPS coordinates helper, and personal emergency contacts.',
        descriptionNe:
          'नेपालको १०२ एम्बुलेन्स, प्रमाणित आपत्कालीन नम्बरहरू, GPS निर्देशांक र व्यक्तिगत आपत्कालीन सम्पर्क सहायता।',
        actionEn: 'Open SOS Center',
        actionNe: 'SOS केन्द्र खोल्नुहोस्',
        access: 'urgent',
        keywords: 'sos emergency 102 ambulance police fire urgent helpline',
      },
      {
        id: 'svc-hospitals',
        category: 'discovery',
        route: '/hospitals',
        icon: Building2,
        titleEn: 'Hospitals & Near-Me Map',
        titleNe: 'अस्पताल र नजिकको नक्सा',
        descriptionEn:
          'Search Nepal hospitals, emergency wards, and clinics with live OpenStreetMap discovery and interactive distance filtering.',
        descriptionNe:
          'ओपनस्ट्रिटम्याप र नजिकको दूरी अनुसार नेपालका अस्पताल, इमर्जेन्सी वार्ड र क्लिनिकहरू खोज्नुहोस्।',
        actionEn: 'Find Hospitals',
        actionNe: 'अस्पताल खोज्नुहोस्',
        access: 'open',
        keywords: 'hospitals clinic map nearby location openstreetmap er emergency ward',
      },
      {
        id: 'svc-doctors',
        category: 'discovery',
        route: '/doctors',
        icon: Stethoscope,
        titleEn: 'Verified Doctors Directory',
        titleNe: 'प्रमाणित चिकित्सक निर्देशिका',
        descriptionEn:
          'Browse verified doctors by specialty, language, hospital affiliation, consultation fee, and availability.',
        descriptionNe:
          'विशेषज्ञता, भाषा, अस्पताल, शुल्क र उपलब्धता अनुसार प्रमाणित चिकित्सकहरू हेर्नुहोस्।',
        actionEn: 'Browse Doctors',
        actionNe: 'डाक्टर हेर्नुहोस्',
        access: 'open',
        keywords: 'doctors specialist consultation physician opd verified booking',
      },
      {
        id: 'svc-appointments',
        category: 'care',
        route: '/appointments',
        icon: Calendar,
        titleEn: 'Appointments & Visit Tracking',
        titleNe: 'अपोइन्टमेन्ट र भेटघाट तालिका',
        descriptionEn:
          'Book hospital visits or online consultations, track approval status, reschedule, and review past visit details.',
        descriptionNe:
          'अस्पताल वा अनलाइन परामर्श बुक गर्नुहोस्, अवस्था हेर्नुहोस् र मिति सार्नुहोस् वा विवरण समीक्षा गर्नुहोस्।',
        actionEn: 'Manage Visits',
        actionNe: 'अपोइन्टमेन्ट हेर्नुहोस्',
        access: 'auth',
        keywords: 'appointments book schedule opd video consultation status',
      },
      {
        id: 'svc-messages',
        category: 'care',
        route: '/messages',
        icon: MessageSquare,
        titleEn: 'Private Chat, Voice & Video Calls',
        titleNe: 'निजी च्याट, अडियो र भिडियो कल',
        descriptionEn:
          'Secure real-time messaging with your care team, voice notes, file sharing, and peer-to-peer audio/video consultations.',
        descriptionNe:
          'चिकित्सकसँग सुरक्षित रियल-टाइम सन्देश, भ्वाइस नोट, कागजात सेयर र अडियो/भिडियो परामर्श।',
        actionEn: 'Open Messages',
        actionNe: 'सन्देश खोल्नुहोस्',
        access: 'auth',
        keywords: 'messages chat audio video call doctor telehealth webrtc',
      },
      {
        id: 'svc-medicines',
        category: 'care',
        route: '/medicines',
        icon: Pill,
        titleEn: 'Prescriptions & Medicine Reminders',
        titleNe: 'औषधि र दैनिक रिमाइन्डर',
        descriptionEn:
          'Track doctor prescriptions, dosage schedules, morning-evening medicine reminders, and adherence logs.',
        descriptionNe:
          'चिकित्सकको प्रेस्क्रिप्सन, खाने समय, मात्रा र दैनिक औषधि सेवन तालिका ट्र्याक गर्नुहोस्।',
        actionEn: 'View Medicines',
        actionNe: 'औषधि तालिका हेर्नुहोस्',
        access: 'auth',
        keywords: 'medicines prescriptions dosage pill reminder adherence pharmacy',
      },
      {
        id: 'svc-records',
        category: 'care',
        route: '/records',
        icon: FileText,
        titleEn: 'Medical Records Vault',
        titleNe: 'मेडिकल रेकर्ड भण्डार',
        descriptionEn:
          'Store and organize lab reports, discharge summaries, imaging PDFs, and personal clinical notes in one encrypted space.',
        descriptionNe:
          'प्रयोगशाला रिपोर्ट, डिस्चार्ज सारांश, एक्स-रे PDF र स्वास्थ्य अभिलेख सुरक्षित रूपमा राख्नुहोस्।',
        actionEn: 'Open Records Vault',
        actionNe: 'रेकर्ड खोल्नुहोस्',
        access: 'auth',
        keywords: 'medical records lab reports pdf vault documents health files',
      },
      {
        id: 'svc-maternal',
        category: 'wellness',
        route: '/maternal-care',
        icon: Baby,
        titleEn: 'Pregnancy & Maternal Care',
        titleNe: 'मातृ तथा नवजात शिशु हेरचाह',
        descriptionEn:
          'Track trimester milestones, ANC clinic visits, newborn growth logs, caregiver links, and danger-sign awareness.',
        descriptionNe:
          'गर्भावस्थाको सप्ताह, ANC जाँच तालिका, नवजात शिशु विकास, परिवार सहयोग र स्वास्थ्य शिक्षा।',
        actionEn: 'Open Maternal Care',
        actionNe: 'मातृ हेरचाह खोल्नुहोस्',
        access: 'auth',
        keywords: 'maternal pregnancy baby anc newborn trimester mother care',
      },
      {
        id: 'svc-ai',
        category: 'wellness',
        route: '/ai-assistant',
        icon: Sparkles,
        titleEn: 'AI Health Information Assistant',
        titleNe: 'AI स्वास्थ्य जानकारी सहायक',
        descriptionEn:
          'Private patient-managed Gemini assistant for plain-language health literacy, prescription explanation, and visit preparation.',
        descriptionNe:
          'सरल भाषामा स्वास्थ्य जानकारी, औषधि बुझाइ र चिकित्सक भेटको तयारीका लागि निजी AI सहायक।',
        actionEn: 'Open AI Assistant',
        actionNe: 'AI सहायक खोल्नुहोस्',
        access: 'open',
        keywords: 'ai assistant gemini health literacy summary symptoms prepare',
      },
      {
        id: 'svc-notifications',
        category: 'wellness',
        route: '/notifications',
        icon: Bell,
        titleEn: 'Care Alerts & Notifications',
        titleNe: 'सूचना तथा स्वास्थ्य अलर्टहरू',
        descriptionEn:
          'Review appointment updates, doctor responses, missed call alerts, and real-time care notifications.',
        descriptionNe:
          'अपोइन्टमेन्ट अपडेट, डाक्टरको सन्देश, कल अलर्ट र अन्य स्वास्थ्य सूचनाहरू एकै ठाउँमा हेर्नुहोस्।',
        actionEn: 'View Notifications',
        actionNe: 'सूचना हेर्नुहोस्',
        access: 'auth',
        keywords: 'notifications alerts bell reminders updates messages',
      },
      {
        id: 'svc-easy-mode',
        category: 'support',
        route: '/easy-mode',
        icon: Accessibility,
        titleEn: 'Easy Mode (Large Text & Controls)',
        titleNe: 'सजिलो मोड (ठूलो अक्षर र बटन)',
        descriptionEn:
          'Larger typography, clear action cards, and high-visibility shortcuts for seniors and first-time smartphone users.',
        descriptionNe:
          'ज्येष्ठ नागरिक र सहज प्रयोगका लागि ठूलो अक्षर, स्पष्ट बटन र द्रुत आपत्कालीन पहुँच।',
        actionEn: 'Open Easy Mode',
        actionNe: 'सजिलो मोड खोल्नुहोस्',
        access: 'open',
        keywords: 'easy mode accessibility seniors large text simple mode',
      },
      {
        id: 'svc-profile',
        category: 'support',
        route: '/profile',
        icon: UserCheck,
        titleEn: 'Health Profile & Emergency Contact',
        titleNe: 'स्वास्थ्य प्रोफाइल र आपत्कालीन सम्पर्क',
        descriptionEn:
          'Keep your blood group, allergies, chronic conditions, and trusted personal emergency contact up to date.',
        descriptionNe:
          'रक्त समूह, एलर्जी, दीर्घ रोग र आपत्कालीन परिवारजनको सम्पर्क विवरण अद्यावधिक राख्नुहोस्।',
        actionEn: 'Edit Profile',
        actionNe: 'प्रोफाइल हेर्नुहोस्',
        access: 'auth',
        keywords: 'profile blood group allergies emergency contact account',
      },
      {
        id: 'svc-settings',
        category: 'support',
        route: '/settings',
        icon: Settings,
        titleEn: 'Language & Preferences',
        titleNe: 'भाषा र प्राथमिकता सेटिङ',
        descriptionEn:
          'Switch between English and Nepali, Easy Mode accessibility, read-aloud controls, and notification settings.',
        descriptionNe:
          'नेपाली/अङ्ग्रेजी भाषा, सजिलो मोड पहुँच सुविधा, पढेर सुनाउने र सूचना प्राथमिकता सेटिङ व्यवस्थापन गर्नुहोस्।',
        actionEn: 'Open Settings',
        actionNe: 'सेटिङ खोल्नुहोस्',
        access: 'open',
        keywords: 'settings language nepali english easy mode notifications preferences',
      },
      {
        id: 'svc-onboarding',
        category: 'support',
        route: '/onboarding',
        icon: Compass,
        titleEn: 'Interactive Guided Tour',
        titleNe: 'प्लेटफर्म मार्गदर्शन भ्रमण',
        descriptionEn:
          'Step-by-step walkthrough showing how patients and families use SwasthyaSetu safely.',
        descriptionNe:
          'स्वास्थ्य सेतुका सुविधाहरू सुरक्षित रूपमा कसरी प्रयोग गर्ने भन्ने चरणबद्ध मार्गदर्शन।',
        actionEn: 'Start Tour',
        actionNe: 'मार्गदर्शन सुरु गर्नुहोस्',
        access: 'open',
        keywords: 'onboarding tour walkthrough guide learn',
      },
      {
        id: 'svc-help',
        category: 'support',
        route: '/help',
        icon: HelpCircle,
        titleEn: 'Help Guide & FAQ',
        titleNe: 'सहायता र बारम्बार सोधिने प्रश्न',
        descriptionEn:
          'Clear answers about doctor verification, emergency calling, privacy controls, and booking visits.',
        descriptionNe:
          'चिकित्सक प्रमाणीकरण, आपत्कालीन सेवा, गोपनीयता र अपोइन्टमेन्ट सम्बन्धी स्पष्ट उत्तरहरू।',
        actionEn: 'View Help Center',
        actionNe: 'सहायता हेर्नुहोस्',
        access: 'open',
        keywords: 'help faq questions support manual documentation',
      },
      {
        id: 'svc-contact',
        category: 'support',
        route: '/contact',
        icon: Mail,
        titleEn: 'Contact Support & Feedback',
        titleNe: 'सम्पर्क र सुझाव पठाउनुहोस्',
        descriptionEn:
          'Reach the SwasthyaSetu support team for hospital listing corrections or technical assistance.',
        descriptionNe:
          'अस्पताल विवरण सुधार वा प्राविधिक सहयोगका लागि स्वास्थ्य सेतु टोलीलाई सन्देश पठाउनुहोस्।',
        actionEn: 'Contact Us',
        actionNe: 'सम्पर्क गर्नुहोस्',
        access: 'open',
        keywords: 'contact support email feedback message helpdesk',
      },
      {
        id: 'svc-about',
        category: 'support',
        route: '/about',
        icon: Info,
        titleEn: 'About SwasthyaSetu & Roadmap',
        titleNe: 'स्वास्थ्य सेतुको बारेमा र संरचना',
        descriptionEn:
          'Learn how SwasthyaSetu bridges care access across Nepal with verified facilities and doctors.',
        descriptionNe:
          'नेपालभरि स्वास्थ्य सेवाको पहुँच विस्तार गर्ने स्वास्थ्य सेतुको उद्देश्य र कार्यविधि बुझ्नुहोस्।',
        actionEn: 'Read About Us',
        actionNe: 'हाम्रोबारे पढ्नुहोस्',
        access: 'open',
        keywords: 'about how it works overview architecture app preview',
      },
      {
        id: 'svc-app-preview',
        category: 'support',
        route: '/app-preview',
        icon: Layers,
        titleEn: 'Platform Architecture & Modules',
        titleNe: 'प्लेटफर्म मोड्युल र संरचना',
        descriptionEn:
          'Explore the complete map of clinical modules, workspaces, and connected patient workflows.',
        descriptionNe:
          'प्लेटफर्मका सबै क्लिनिकल मोड्युल र कार्यप्रणालीको समग्र संरचना हेर्नुहोस्।',
        actionEn: 'Explore Modules',
        actionNe: 'संरचना हेर्नुहोस्',
        access: 'open',
        keywords: 'modules app preview structure sitemap overview',
      },
    ];

    if (user) {
      items.push({
        id: 'svc-patient-dashboard',
        category: 'care',
        route: '/dashboard',
        icon: LayoutGrid,
        titleEn: 'Patient Health Dashboard',
        titleNe: 'बिरामी स्वास्थ्य ड्यासबोर्ड',
        descriptionEn:
          'Unified overview of your upcoming appointments, medicines, notifications, and quick actions.',
        descriptionNe:
          'आगामी अपोइन्टमेन्ट, औषधि तालिका, सूचना र द्रुत कार्यहरूको एकीकृत ड्यासबोर्ड।',
        actionEn: 'Open Dashboard',
        actionNe: 'ड्यासबोर्ड खोल्नुहोस्',
        access: 'auth',
        keywords: 'patient dashboard home overview summary',
      });
    }

    if (isDoctor) {
      items.push({
        id: 'svc-doctor-portal',
        category: 'care',
        route: '/dashboard/doctor',
        icon: Stethoscope,
        titleEn: 'Doctor Clinical Workspace',
        titleNe: 'चिकित्सक क्लिनिकल कार्यस्थल',
        descriptionEn:
          'Manage patient appointment queues, consultation schedules, prescriptions, and clinical messages.',
        descriptionNe:
          'बिरामी अपोइन्टमेन्ट, परामर्श समय, प्रेस्क्रिप्सन र सन्देश व्यवस्थापन गर्नुहोस्।',
        actionEn: 'Open Doctor Portal',
        actionNe: 'चिकित्सक पोर्टल खोल्नुहोस्',
        access: 'auth',
        keywords: 'doctor workspace portal clinical patients queue',
      });
    }

    if (isAdmin) {
      items.push({
        id: 'svc-admin-console',
        category: 'support',
        route: '/dashboard/admin',
        icon: ShieldCheck,
        titleEn: 'Platform Administration Console',
        titleNe: 'प्रशासन र प्रमाणीकरण कन्सोल',
        descriptionEn:
          'Verify doctor credentials, curate hospital listings, publish announcements, and review platform safety logs.',
        descriptionNe:
          'चिकित्सक प्रमाणीकरण, अस्पताल व्यवस्थापन र प्लेटफर्म सूचना प्रशासन।',
        actionEn: 'Open Admin Console',
        actionNe: 'प्रशासन खोल्नुहोस्',
        access: 'auth',
        keywords: 'admin console verification moderation analytics',
      });
    }

    if (!isDoctor && !isAdmin) {
      items.push({
        id: 'svc-apply-doctor',
        category: 'support',
        route: '/apply-doctor',
        icon: UserPlus,
        titleEn: 'Apply as a Verified Doctor',
        titleNe: 'प्रमाणित चिकित्सकको रूपमा आवेदन दिनुहोस्',
        descriptionEn:
          'Submit NMC credentials and specialty details to join the verified SwasthyaSetu doctor network.',
        descriptionNe:
          'NMC प्रमाणपत्र र विशेषज्ञता पेश गरी प्रमाणित चिकित्सक नेटवर्कमा आबद्ध हुनुहोस्।',
        actionEn: 'Apply Now',
        actionNe: 'आवेदन दिनुहोस्',
        access: 'open',
        keywords: 'apply doctor nmc verification medical license join',
      });
    }

    return items;
  }, [user, isDoctor, isAdmin]);

  const categories: Array<{ id: ServiceCategoryId; labelEn: string; labelNe: string }> = [
    { id: 'all', labelEn: 'All Services', labelNe: 'सबै सेवाहरू' },
    { id: 'discovery', labelEn: 'Discovery & Emergency', labelNe: 'खोज र आपत्कालीन' },
    { id: 'care', labelEn: 'Care & Consultations', labelNe: 'परामर्श र उपचार' },
    { id: 'wellness', labelEn: 'Family & Smart Guidance', labelNe: 'परिवार र मार्गदर्शन' },
    { id: 'support', labelEn: 'Account & Support', labelNe: 'खाता र सहायता' },
  ];

  const filteredServices = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return allServices.filter((item) => {
      const matchesCat = activeCategory === 'all' || item.category === activeCategory;
      if (!matchesCat) return false;
      if (!normalizedQuery) return true;
      const haystack = `${item.titleEn} ${item.titleNe} ${item.descriptionEn} ${item.descriptionNe} ${item.keywords}`.toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [allServices, activeCategory, query]);

  return (
    <div className="bg-canvas text-ink">
      <PageHeader
        variant="crimson"
        kicker={isNe ? 'स्वास्थ्य सेवा निर्देशिका' : 'Healthcare Services Directory'}
        title={isNe ? 'तपाईंलाई चाहिने हरेक स्वास्थ्य सेवा, एकै स्थानमा' : 'Every Healthcare Service, One Connected Hub'}
        description={
          isNe
            ? 'आपत्कालीन १०२ समन्वय, नजिकको अस्पताल खोज, प्रमाणित डाक्टर परामर्श, औषधि तालिका र मातृ हेरचाह सिधै खोल्नुहोस्।'
            : 'Launch verified hospital discovery, doctor consultations, prescriptions, medical records, maternal care, and 24/7 SOS tools directly.'
        }
        icon={<LayoutGrid className="h-5 w-5" aria-hidden="true" />}
        actions={
          <Emergency102Button
            to="/emergency"
            onCrimson
            size="md"
            label={isNe ? 'आपत्कालीन १०२ / SOS' : 'Emergency 102 / SOS'}
          />
        }
      />

      {/* Search & Category Filter Controls */}
      <section className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8 lg:py-12">
        <div className="rounded-2xl border border-border bg-surface p-4 shadow-[var(--cc-shadow-sm)] sm:p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative flex-1 lg:max-w-md">
              <Search
                className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted"
                aria-hidden="true"
              />
              <label htmlFor="services-search-input" className="sr-only">
                {isNe ? 'सेवा खोज्नुहोस्' : 'Search services'}
              </label>
              <input
                id="services-search-input"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={
                  isNe
                    ? 'सेवा, अस्पताल वा हेरचाह खोज्नुहोस्...'
                    : 'Search services, hospitals, care...'
                }
                className="min-h-11 w-full rounded-xl border border-border-strong bg-canvas pl-10 pr-10 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label={isNe ? 'खोज मेटाउनुहोस्' : 'Clear search'}
                  className="absolute right-2.5 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : null}
            </div>

            <div
              role="tablist"
              aria-label={isNe ? 'सेवा वर्गहरू' : 'Service categories'}
              className="flex flex-wrap items-center gap-1.5"
            >
              {categories.map((cat) => {
                const selected = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    onClick={() => setActiveCategory(cat.id)}
                    className={`min-h-10 rounded-xl px-3.5 py-1.5 text-xs sm:text-sm whitespace-nowrap cursor-pointer cc-transition ${
                      selected
                        ? 'bg-brand font-semibold text-white shadow-[var(--cc-shadow-sm)]'
                        : 'border border-border-strong bg-white font-semibold text-black hover:bg-surface-subtle'
                    }`}
                  >
                    {isNe ? cat.labelNe : cat.labelEn}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Results Count */}
        <div className="mt-6 flex items-center justify-between text-xs font-medium text-ink-muted">
          <span className="tabular-nums">
            {isNe
              ? `${filteredServices.length} वटा सेवा देखाइएको छ`
              : `Showing ${filteredServices.length} active ${filteredServices.length === 1 ? 'service' : 'services'}`}
          </span>
          {activeCategory !== 'all' || query ? (
            <button
              type="button"
              onClick={() => {
                setActiveCategory('all');
                setQuery('');
              }}
              className="font-semibold text-brand hover:underline cursor-pointer"
            >
              {isNe ? 'सबै फिल्टर हटाउनुहोस्' : 'Reset filters'}
            </button>
          ) : null}
        </div>

        {/* Service Cards Grid */}
        {filteredServices.length === 0 ? (
          <div className="mt-6">
            <EmptyState
              icon={<Search className="h-5 w-5" aria-hidden="true" />}
              title={isNe ? 'कुनै मिल्दो सेवा फेला परेन' : 'No matching services found'}
              description={
                isNe
                  ? 'अर्को शब्द प्रयास गर्नुहोस् वा सबै सेवाहरू हेर्न फिल्टर रिसेट गर्नुहोस्।'
                  : 'Try another search term or reset your category filter to browse all SwasthyaSetu services.'
              }
              action={
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setActiveCategory('all');
                    setQuery('');
                  }}
                >
                  {isNe ? 'सबै सेवाहरू देखाउनुहोस्' : 'Show All Services'}
                </Button>
              }
            />
          </div>
        ) : (
          <div className="mt-6 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {filteredServices.map((service) => {
              const Icon = service.icon;
              const isUrgent = service.access === 'urgent';
              const isOpen = service.access === 'open';

              return (
                <AppLink
                  key={service.id}
                  to={service.route}
                  className={`group flex flex-col justify-between rounded-2xl border p-6 shadow-[var(--cc-shadow-sm)] cc-transition hover:-translate-y-0.5 ${
                    isUrgent
                      ? 'border-emergency/40 bg-emergency-soft/55 hover:border-emergency'
                      : 'border-border bg-surface hover:border-brand/45'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-3">
                      <span
                        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                          isUrgent
                            ? 'bg-emergency text-on-emergency'
                            : 'bg-brand-soft text-brand'
                        }`}
                      >
                        <Icon className="h-5 w-5" aria-hidden="true" />
                      </span>
                      <span
                        className={`inline-flex items-center rounded-lg px-2.5 py-0.5 text-xs font-semibold ${
                          isUrgent
                            ? 'bg-emergency text-white'
                            : isOpen
                              ? 'bg-success-soft text-success'
                              : 'bg-surface-subtle text-ink-secondary'
                        }`}
                      >
                        {isUrgent
                          ? isNe
                            ? '२४/७ आपत्कालीन'
                            : '24/7 Urgent'
                          : isOpen
                            ? isNe
                              ? 'खुला पहुँच'
                              : 'Open Access'
                            : user
                              ? isNe
                                ? 'सक्रिय'
                                : 'Available'
                              : isNe
                                ? 'साइन इन आवश्यक'
                                : 'Sign In'}
                      </span>
                    </div>

                    <h2
                      className={`mt-4 font-display text-lg font-bold tracking-tight ${
                        isUrgent ? 'text-emergency' : 'text-ink group-hover:text-brand'
                      }`}
                    >
                      {isNe ? service.titleNe : service.titleEn}
                    </h2>
                    <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                      {isNe ? service.descriptionNe : service.descriptionEn}
                    </p>
                  </div>

                  <div className="mt-5 flex items-center justify-between border-t border-border/70 pt-3.5 text-sm font-semibold">
                    <span className={isUrgent ? 'text-emergency' : 'text-brand'}>
                      {isNe ? service.actionNe : service.actionEn}
                    </span>
                    <ArrowRight
                      className={`h-4 w-4 transition-transform group-hover:translate-x-0.5 ${
                        isUrgent ? 'text-emergency' : 'text-brand'
                      }`}
                      aria-hidden="true"
                    />
                  </div>
                </AppLink>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
