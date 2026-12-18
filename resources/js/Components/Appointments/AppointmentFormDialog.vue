<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { useForm } from '@inertiajs/vue3';
import { useDisplay } from 'vuetify';
import { formatTime } from '../../utils/time';
import type { AppointmentAssignee, AppointmentService } from '../../types/appointments';

const props = defineProps<{
    modelValue: boolean;
    date: string;
    assignees: AppointmentAssignee[];
    services: AppointmentService[];
    canAssign: boolean;
    canManageDeposit: boolean;
    redemption?: { id: number; client_name: string; client_phone: string | null; service_id: number } | null;
}>();
const emit = defineEmits<{ 'update:modelValue': [value: boolean] }>();
const { xs } = useDisplay();
const selectedServiceIds = ref<number[]>([]);
const servicesMenuOpen = ref(false);
const samePerson = ref(true);
const commonAssignee = ref<number | null>(null);
const availabilityLoading = ref(false);
const availabilityLoaded = ref(false);
const availableTimes = ref<string[]>([]);
const availabilityMessage = ref('Selecciona los servicios para consultar horarios disponibles.');
let availabilityTimer: ReturnType<typeof setTimeout> | undefined;
let availabilityController: AbortController | undefined;
let availabilitySequence = 0;
const form = useForm({
    client_name: '',
    client_phone: '',
    date: props.date,
    start_time: '',
    items: [] as Array<{ service_id: number; assigned_to: number | null; quantity: number; duration_minutes: number }>,
    notes: '',
    has_deposit: false,
    deposit: { amount: '', payment_method: 'cash', note: '' },
});
const selectedItems = computed(() =>
    form.items
        .map((item, index) => ({ item, index, service: props.services.find((service) => service.id === item.service_id) }))
        .filter((entry) => entry.service),
);
const duration = computed(() => form.items.reduce((sum, item) => sum + item.duration_minutes * item.quantity, 0));
const total = computed(() => (props.redemption ? 0 : selectedItems.value.reduce((sum, entry) => sum + Number(entry.service!.price) * entry.item.quantity, 0)));
const depositIsValid = computed(() => !form.has_deposit || (Number(form.deposit.amount) > 0 && Number(form.deposit.amount) <= total.value));
const canSave = computed(() => availableTimes.value.includes(form.start_time) && depositIsValid.value && !availabilityLoading.value && !form.processing);
const depositFee = computed(() => (form.deposit.payment_method === 'card' ? Math.round(Number(form.deposit.amount || 0) * 4) / 100 : 0));
const depositNet = computed(() => Math.max(0, Number(form.deposit.amount || 0) - depositFee.value));

function segment(index: number, item: { duration_minutes: number; quantity: number }): string {
    const [hours, minutes] = form.start_time.split(':').map(Number);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return '—';
    const start = hours * 60 + minutes + form.items.slice(0, index).reduce((sum, line) => sum + line.duration_minutes * line.quantity, 0);
    const end = start + item.duration_minutes * item.quantity;
    return `${formatTime(`${String(Math.floor(start / 60) % 24).padStart(2, '0')}:${String(start % 60).padStart(2, '0')}`)} – ${formatTime(`${String(Math.floor(end / 60) % 24).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}`)}`;
}

function csrfToken(): string {
    return document.querySelector('meta[name="csrf-token"]')?.getAttribute('content') ?? '';
}

async function loadAvailability(): Promise<void> {
    if (!props.modelValue) return;
    const sequence = ++availabilitySequence;
    availabilityController?.abort();
    availabilityController = new AbortController();
    if (!form.date || !form.items.length || form.items.some((item) => !item.assigned_to)) {
        availabilityLoaded.value = false;
        availableTimes.value = [];
        form.start_time = '';
        availabilityMessage.value = 'Selecciona los servicios para consultar horarios disponibles.';
        return;
    }
    availabilityLoading.value = true;
    try {
        const response = await fetch('/appointments/availability', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-CSRF-TOKEN': csrfToken(), 'X-Requested-With': 'XMLHttpRequest' },
            body: JSON.stringify({ date: form.date, items: form.items }),
            signal: availabilityController.signal,
        });
        if (!response.ok) throw new Error();
        const payload = (await response.json()) as { available_times: string[]; has_availability: boolean };
        if (sequence !== availabilitySequence) return;
        availableTimes.value = payload.available_times;
        availabilityLoaded.value = true;
        if (!availableTimes.value.includes(form.start_time)) form.start_time = '';
        availabilityMessage.value = payload.has_availability ? '' : 'No hay horarios disponibles para esta configuración.';
    } catch {
        if (sequence !== availabilitySequence || availabilityController?.signal.aborted) return;
        availableTimes.value = [];
        form.start_time = '';
        availabilityLoaded.value = true;
        availabilityMessage.value = 'No se pudieron consultar los horarios disponibles.';
    } finally {
        if (sequence === availabilitySequence) availabilityLoading.value = false;
    }
}

function scheduleAvailability(): void {
    if (availabilityTimer) clearTimeout(availabilityTimer);
    availabilityTimer = setTimeout(() => {
        void loadAvailability();
    }, 250);
}

function closeServicesMenu(): void {
    servicesMenuOpen.value = false;
}
function addRepeated(item: { service_id: number; assigned_to: number | null; duration_minutes: number }): void {
    form.items.push({ ...item, quantity: 1 });
}

watch(
    () => props.modelValue,
    (open) => {
        if (!open) {
            availabilityController?.abort();
            clearTimeout(availabilityTimer);
            availabilitySequence++;
            availabilityLoading.value = false;
            return;
        }
        selectedServiceIds.value = props.redemption ? [props.redemption.service_id] : [];
        servicesMenuOpen.value = false;
        samePerson.value = true;
        commonAssignee.value = props.assignees[0]?.id ?? null;
        availabilityLoaded.value = false;
        availableTimes.value = [];
        availabilityMessage.value = 'Selecciona los servicios para consultar horarios disponibles.';
        const rewardItems = props.redemption
            ? [
                  {
                      service_id: props.redemption.service_id,
                      assigned_to: props.assignees[0]?.id ?? null,
                      quantity: 1,
                      duration_minutes: props.services.find((s) => s.id === props.redemption?.service_id)?.duration_minutes ?? 60,
                  },
              ]
            : [];
        form.defaults({
            client_name: props.redemption?.client_name ?? '',
            client_phone: props.redemption?.client_phone ?? '',
            date: props.date,
            start_time: '',
            items: rewardItems,
            notes: '',
            has_deposit: false,
            deposit: { amount: '', payment_method: 'cash', note: '' },
        })
            .reset()
            .clearErrors();
    },
);
watch(selectedServiceIds, (ids) => {
    const previous = new Map(form.items.map((item) => [item.service_id, item]));
    form.items = ids.map(
        (id) =>
            previous.get(id) ?? {
                service_id: id,
                assigned_to: commonAssignee.value,
                quantity: 1,
                duration_minutes: props.services.find((service) => service.id === id)?.duration_minutes ?? 5,
            },
    );
});
watch(commonAssignee, (id) => {
    if (samePerson.value || !props.canAssign)
        form.items.forEach((item) => {
            item.assigned_to = id;
        });
});
watch(samePerson, (active) => {
    if (active)
        form.items.forEach((item) => {
            item.assigned_to = commonAssignee.value;
        });
});
watch(
    () => [form.date, form.items.map((item) => `${item.service_id}:${item.assigned_to}:${item.quantity}:${item.duration_minutes}`).join('|')],
    scheduleAvailability,
);
function close(): void {
    if (!form.processing) emit('update:modelValue', false);
}
function save(): void {
    if (canSave.value)
        form.post(props.redemption ? `/loyalty/redemptions/${props.redemption.id}/appointment` : '/appointments', {
            preserveScroll: true,
            onSuccess: () => emit('update:modelValue', false),
        });
}
function money(value: number | string): string {
    return new Intl.NumberFormat('es-HN', { style: 'currency', currency: 'HNL' }).format(Number(value));
}
onBeforeUnmount(() => {
    clearTimeout(availabilityTimer);
    availabilityController?.abort();
    availabilitySequence++;
});
</script>

<template>
    <VDialog
        :model-value="modelValue"
        :fullscreen="xs"
        :persistent="form.processing"
        max-width="780"
        scrollable
        @update:model-value="(value) => (value ? undefined : close())"
    >
        <VCard class="appointment-form-dialog"
            ><VToolbar color="surface" flat
                ><VToolbarTitle class="font-weight-bold">{{ redemption ? 'Agendar premio gratis' : 'Nueva cita' }}</VToolbarTitle
                ><VBtn icon="mdi-close" aria-label="Cerrar nueva cita" :disabled="form.processing" @click="close" /></VToolbar
            ><VDivider />
            <VCardText class="pa-4 pa-sm-7"
                ><VForm @submit.prevent="save"
                    ><div class="form-section-title">Información de la clienta</div>
                    <VRow
                        ><VCol cols="12" sm="7"
                            ><VTextField
                                v-model="form.client_name"
                                :readonly="!!redemption"
                                label="Nombre de la clienta"
                                :error-messages="form.errors.client_name" /></VCol
                        ><VCol cols="12" sm="5"
                            ><VTextField
                                v-model="form.client_phone"
                                :readonly="!!redemption"
                                label="Teléfono (opcional)"
                                :error-messages="form.errors.client_phone" /></VCol></VRow
                    ><VTextField v-model="form.date" type="date" label="Fecha" :error-messages="form.errors.date" />
                    <div class="form-section-title mt-2">Servicios</div>
                    <VAutocomplete
                        v-model="selectedServiceIds"
                        :disabled="!!redemption"
                        v-model:menu="servicesMenuOpen"
                        label="Selecciona uno o varios servicios"
                        :items="services"
                        item-title="name"
                        item-value="id"
                        multiple
                        chips
                        closable-chips
                        :error-messages="form.errors.items"
                        @update:model-value="closeServicesMenu"
                    />
                    <VAlert v-if="selectedItems.length && !canAssign" type="info" variant="tonal" density="compact" class="mb-3"
                        >Tú realizarás los servicios de esta cita</VAlert
                    >
                    <template v-if="canAssign"
                        ><VSwitch
                            v-if="selectedItems.length"
                            v-model="samePerson"
                            label="Una misma persona realizará todos los servicios"
                            color="primary"
                            hide-details
                            class="mb-3" /><VSelect
                            v-if="samePerson && selectedItems.length"
                            v-model="commonAssignee"
                            label="Persona asignada"
                            :items="assignees"
                            item-title="name"
                            item-value="id"
                    /></template>
                    <VCard v-for="entry in selectedItems" :key="`${entry.item.service_id}-${entry.index}`" variant="outlined" class="pa-4 mb-3" rounded="lg"
                        ><div class="d-flex justify-space-between ga-3">
                            <div class="font-weight-bold">{{ entry.service!.name }} · {{ redemption ? 'Premio gratuito' : money(entry.service!.price) }}</div>
                            <VBtn v-if="!redemption" size="small" variant="text" prepend-icon="mdi-plus" @click="addRepeated(entry.item)">Repetir</VBtn>
                        </div>
                        <div class="text-caption text-medium-emphasis mb-3">
                            Una reserva por servicio · Tiempo habitual: {{ entry.service!.duration_minutes }} min
                        </div>
                        <VTextField
                            v-model.number="entry.item.duration_minutes"
                            type="number"
                            min="5"
                            max="480"
                            step="5"
                            label="Duración reservada"
                            suffix="min"
                        /><VSelect
                            v-if="canAssign && !samePerson"
                            v-model="entry.item.assigned_to"
                            label="Persona asignada"
                            :items="assignees"
                            item-title="name"
                            item-value="id"
                        />
                        <div class="text-caption text-primary">Horario: {{ segment(entry.index, entry.item) }}</div></VCard
                    >
                    <div class="form-section-title mt-5">Horario disponible</div>
                    <VProgressLinear v-if="availabilityLoading" indeterminate color="primary" class="mb-3" /><VSelect
                        v-model="form.start_time"
                        label="Hora"
                        :items="availableTimes.map((value) => ({ title: formatTime(value), value }))"
                        :loading="availabilityLoading"
                        :disabled="!availableTimes.length"
                        :error-messages="form.errors.start_time"
                    /><VAlert v-if="availabilityMessage" :type="availabilityLoaded ? 'warning' : 'info'" variant="tonal" density="compact" class="mb-4">{{
                        availabilityMessage
                    }}</VAlert>
                    <VAlert v-if="redemption" type="info" variant="tonal" class="mb-4"
                        >Este premio no se cobra, no admite adelantos y no genera puntos por compra. Al agendar se conservará hasta la cita. Si cancelas la
                        cita, se reintegran los puntos del canje.</VAlert
                    >
                    <VAlert v-if="form.hasErrors" type="error" class="mb-4">{{ Object.values(form.errors).join(' ') }}</VAlert>
                    <section v-if="canManageDeposit && !redemption" class="mt-5">
                        <div class="form-section-title">Adelanto</div>
                        <VRadioGroup v-model="form.has_deposit" inline hide-details class="mb-3"
                            ><VRadio label="Sin adelanto" :value="false" /><VRadio label="Registrar adelanto" :value="true" /></VRadioGroup
                        ><VCard v-if="form.has_deposit" variant="outlined" rounded="lg" class="pa-4 mb-4"
                            ><VRow
                                ><VCol cols="12" sm="6"
                                    ><VTextField
                                        v-model="form.deposit.amount"
                                        type="number"
                                        min="0.01"
                                        step="0.01"
                                        :max="total"
                                        label="Monto recibido"
                                        prefix="L"
                                        :error-messages="form.errors['deposit.amount']" /></VCol
                                ><VCol cols="12" sm="6"
                                    ><VSelect
                                        v-model="form.deposit.payment_method"
                                        label="Método de pago"
                                        :items="[
                                            { title: 'Efectivo', value: 'cash' },
                                            { title: 'Tarjeta', value: 'card' },
                                            { title: 'Transferencia', value: 'transfer' },
                                        ]"
                                        :error-messages="form.errors['deposit.payment_method']" /></VCol></VRow
                            ><VTextarea
                                v-model="form.deposit.note"
                                label="Nota del adelanto (opcional)"
                                rows="2"
                                counter="500"
                                :error-messages="form.errors['deposit.note']"
                            /><VAlert v-if="form.deposit.payment_method === 'card'" type="info" variant="tonal" density="compact"
                                >Comisión POS 4%: {{ money(depositFee) }} · Neto estimado: {{ money(depositNet) }}</VAlert
                            ></VCard
                        >
                    </section>
                    <VTextarea v-model="form.notes" label="Notas (opcional)" rows="3" counter="1000" :error-messages="form.errors.notes" />
                    <div class="summary-grid mt-4">
                        <div>
                            <span>Duración</span><strong>{{ duration }} min</strong>
                        </div>
                        <div>
                            <span>Total estimado</span><strong>{{ money(total) }}</strong>
                        </div>
                    </div></VForm
                ></VCardText
            >
            <VDivider /><VCardActions class="pa-4 dialog-actions"
                ><VBtn variant="text" :disabled="form.processing" @click="close">Cancelar</VBtn><VSpacer /><VBtn
                    color="primary"
                    :loading="form.processing"
                    :disabled="!canSave"
                    @click="save"
                    >Guardar cita</VBtn
                ></VCardActions
            >
        </VCard>
    </VDialog>
</template>

<style scoped>
.form-section-title {
    font-size: 0.78rem;
    font-weight: 800;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: rgb(var(--v-theme-primary));
    margin-bottom: 12px;
}
.summary-grid {
    display: grid;
    grid-template-columns: repeat(2, 1fr);
    gap: 12px;
}
.summary-grid div {
    display: flex;
    flex-direction: column;
}
.summary-grid span {
    font-size: 0.75rem;
    color: rgba(var(--v-theme-on-surface), 0.65);
}
@media (max-width: 599px) {
    .summary-grid {
        grid-template-columns: 1fr;
    }
    .dialog-actions {
        align-items: stretch;
        flex-direction: column-reverse;
    }
    .dialog-actions :deep(.v-btn) {
        width: 100%;
    }
}
</style>
