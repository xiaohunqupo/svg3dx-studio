<script setup lang="ts">
import { computed, defineAsyncComponent, ref, watch } from "vue";
import type { GlobalConfigProvider } from "tdesign-vue-next";
import enUS from "tdesign-vue-next/es/locale/en_US";
import zhCN from "tdesign-vue-next/es/locale/zh_CN";
import { useStudioAiAssistantEnabled } from "@/composables/useStudioAiAssistant";
import { locale } from "@/i18n";
import { useChatStore } from "@/stores/chat";

/** CopilotKit / mermaid stay out of the SPA entry until the AI dock is used. */
const AiChatPanel = defineAsyncComponent(
  () => import("@/components/AiChatPanel.vue")
);

const globalConfig = computed(
  () => (locale.value === "zh" ? zhCN : enUS) as unknown as GlobalConfigProvider
);
const showAiAssistant = useStudioAiAssistantEnabled();
const chatStore = useChatStore();

/** After first open, keep the panel mounted so parked tools / thread state survive. */
const aiPanelArmed = ref(chatStore.open || chatStore.settingsOpen);
watch(
  () => chatStore.open || chatStore.settingsOpen,
  (need) => {
    if (need) aiPanelArmed.value = true;
  }
);
const mountAiPanel = computed(
  () => showAiAssistant.value && aiPanelArmed.value
);
</script>

<template>
  <t-config-provider :global-config="globalConfig">
    <router-view />
    <AiChatPanel v-if="mountAiPanel" />
  </t-config-provider>
</template>
