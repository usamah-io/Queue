<script lang="ts">
	import type { SupabaseClient } from '@supabase/supabase-js';
	import { ShieldCheck, Trash2, UserCheck, UserPlus } from '@lucide/svelte';
	import { formatSupabaseError } from '#lib/supabase/errors.ts';
	import type { Database, EventMemberRole } from '#lib/types/database.ts';

	export interface StaffMemberItem {
		userId: string;
		role: EventMemberRole;
		fullName: string;
		displayName: string;
		createdAt: string;
	}

	interface Props {
		supabase: SupabaseClient<Database> | null;
		eventId: string;
		currentUserId: string;
		isAdmin: boolean;
		members: StaffMemberItem[];
		onChanged: () => Promise<void>;
	}

	let { supabase, eventId, currentUserId, isAdmin, members, onChanged }: Props = $props();

	let inviteEmail = $state('');
	let inviteRole = $state<EventMemberRole>('interviewer');
	let adding = $state(false);
	let busyUserId = $state<string | null>(null);
	let confirmingRemoveId = $state<string | null>(null);
	let feedbackError = $state<string | null>(null);
	let feedbackOk = $state<string | null>(null);

	const adminCount = $derived(members.filter((m) => m.role === 'admin').length);

	function clearFeedback() {
		feedbackError = null;
		feedbackOk = null;
	}

	function isLastAdmin(member: StaffMemberItem): boolean {
		return member.role === 'admin' && adminCount <= 1;
	}

	async function handleAddStaff(event: SubmitEvent) {
		event.preventDefault();
		if (!supabase || !isAdmin) return;

		const trimmedEmail = inviteEmail.trim().toLowerCase();
		if (!trimmedEmail) {
			feedbackError = 'Alamat email Google wajib diisi.';
			return;
		}

		adding = true;
		clearFeedback();

		try {
			const { error } = await supabase.rpc('add_event_member_by_email', {
				event_id: eventId,
				member_email: trimmedEmail,
				member_role: inviteRole
			});

			if (error) {
				feedbackError = formatSupabaseError(error, 'Gagal menambahkan staf acara.');
				return;
			}

			inviteEmail = '';
			feedbackOk = `Staf (${inviteRole === 'admin' ? 'Admin' : 'Pewawancara'}) berhasil ditambahkan.`;
			await onChanged();
		} finally {
			adding = false;
		}
	}

	async function handleChangeRole(member: StaffMemberItem, nextRole: EventMemberRole) {
		if (!supabase || !isAdmin || member.role === nextRole) return;

		if (isLastAdmin(member) && nextRole !== 'admin') {
			feedbackError = 'Acara harus memiliki minimal satu admin.';
			return;
		}

		busyUserId = member.userId;
		clearFeedback();

		try {
			const { error } = await supabase
				.from('event_members')
				.update({ role: nextRole })
				.eq('event_id', eventId)
				.eq('user_id', member.userId);

			if (error) {
				feedbackError = formatSupabaseError(error, 'Gagal mengubah peran staf.');
				return;
			}

			feedbackOk = `Peran ${member.fullName || member.displayName} diubah menjadi ${
				nextRole === 'admin' ? 'Admin' : 'Pewawancara'
			}.`;
			await onChanged();
		} finally {
			busyUserId = null;
		}
	}

	async function handleRemoveMember(member: StaffMemberItem) {
		if (!supabase || !isAdmin) return;

		if (isLastAdmin(member)) {
			feedbackError = 'Admin terakhir tidak dapat dihapus dari acara.';
			return;
		}

		busyUserId = member.userId;
		clearFeedback();

		try {
			const { error } = await supabase
				.from('event_members')
				.delete()
				.eq('event_id', eventId)
				.eq('user_id', member.userId);

			if (error) {
				feedbackError = formatSupabaseError(error, 'Gagal menghapus staf dari acara.');
				return;
			}

			confirmingRemoveId = null;
			feedbackOk = `${member.fullName || member.displayName} dihapus dari staf acara.`;
			await onChanged();
		} finally {
			busyUserId = null;
		}
	}
</script>

<div class="stack">
	{#if feedbackError}
		<div class="notice notice-error" role="alert">{feedbackError}</div>
	{/if}
	{#if feedbackOk}
		<div class="notice notice-ok" role="status">{feedbackOk}</div>
	{/if}

	{#if isAdmin}
		<article class="card stack-sm">
			<div class="stack-xs">
				<h2>Tambah Staf Acara</h2>
				<p class="muted" style="font-size: var(--text-sm);">
					Masukkan email akun Google rekan panitia atau pewawancara yang sudah pernah masuk ke
					Queue minimal sekali.
				</p>
			</div>

			<form class="add-staff-form" onsubmit={handleAddStaff}>
				<div class="field">
					<label class="field-label" for="staff-email-input">Email Google</label>
					<input
						id="staff-email-input"
						type="email"
						class="input"
						placeholder="panitia@gmail.com"
						required
						disabled={adding}
						bind:value={inviteEmail}
					/>
				</div>

				<div class="field">
					<label class="field-label" for="staff-role-select">Peran</label>
					<select
						id="staff-role-select"
						class="select"
						disabled={adding}
						bind:value={inviteRole}
					>
						<option value="interviewer">Pewawancara</option>
						<option value="admin">Admin</option>
					</select>
				</div>

				<div class="add-staff-submit">
					<button type="submit" class="btn btn-primary" disabled={adding || !inviteEmail.trim()}>
						<UserPlus size={16} aria-hidden="true" />
						<span>{adding ? 'Menambah...' : 'Tambah Staf'}</span>
					</button>
				</div>
			</form>
		</article>
	{:else}
		<div class="notice notice-warn" role="status">
			Anda masuk sebagai <strong>Pewawancara</strong>. Hanya admin acara yang dapat menambah,
			mengubah peran, atau menghapus staf.
		</div>
	{/if}

	<article class="card stack-sm">
		<div class="row-between">
			<h2>Daftar Staf</h2>
			<span class="chip">{members.length} orang</span>
		</div>

		<ul class="staff-list">
			{#each members as member (member.userId)}
				{@const labelName = member.fullName || member.displayName}
				{@const initial = labelName.trim().charAt(0).toUpperCase() || 'S'}
				{@const isMe = member.userId === currentUserId}
				{@const lockedLastAdmin = isLastAdmin(member)}
				<li class="staff-item">
					<div class="staff-identity">
						<span class="staff-avatar" aria-hidden="true">{initial}</span>
						<div class="stack-xs" style="gap: 0.15rem;">
							<div class="row" style="gap: 0.45rem;">
								<span class="staff-name">{labelName}</span>
								{#if isMe}
									<span class="chip">Anda</span>
								{/if}
							</div>
							<span class="staff-sub">Nama publik: {member.displayName}</span>
						</div>
					</div>

					<div class="staff-actions">
						{#if isAdmin}
							<label class="sr-only" for="role-{member.userId}">Peran {labelName}</label>
							<select
								id="role-{member.userId}"
								class="select role-select"
								value={member.role}
								disabled={busyUserId === member.userId || lockedLastAdmin}
								title={lockedLastAdmin ? 'Minimal harus ada satu admin di acara ini' : 'Ubah peran staf'}
								onchange={(e) =>
									handleChangeRole(member, e.currentTarget.value as EventMemberRole)}
							>
								<option value="interviewer">Pewawancara</option>
								<option value="admin">Admin</option>
							</select>

							{#if confirmingRemoveId === member.userId}
								<button
									type="button"
									class="btn btn-danger"
									disabled={busyUserId === member.userId}
									onclick={() => handleRemoveMember(member)}
								>
									{busyUserId === member.userId ? 'Menghapus...' : 'Konfirmasi'}
								</button>
								<button
									type="button"
									class="btn btn-secondary"
									disabled={busyUserId === member.userId}
									onclick={() => (confirmingRemoveId = null)}
								>
									Batal
								</button>
							{:else}
								<button
									type="button"
									class="btn btn-danger-soft"
									disabled={busyUserId === member.userId || lockedLastAdmin}
									title={lockedLastAdmin ? 'Admin terakhir tidak dapat dihapus' : 'Hapus dari staf'}
									onclick={() => {
										clearFeedback();
										confirmingRemoveId = member.userId;
									}}
								>
									<Trash2 size={15} aria-hidden="true" />
									<span>Hapus</span>
								</button>
							{/if}
						{:else}
							<span class="chip" class:chip-ok={member.role === 'admin'}>
								{#if member.role === 'admin'}
									<ShieldCheck size={14} aria-hidden="true" />
									<span>Admin</span>
								{:else}
									<UserCheck size={14} aria-hidden="true" />
									<span>Pewawancara</span>
								{/if}
							</span>
						{/if}
					</div>
				</li>
			{/each}
		</ul>
	</article>
</div>

<style>
	.add-staff-form {
		display: grid;
		gap: var(--space-3);
		grid-template-columns: minmax(0, 1fr);
		align-items: end;
	}

	@media (min-width: 720px) {
		.add-staff-form {
			grid-template-columns: minmax(0, 1.5fr) minmax(160px, 0.7fr) auto;
		}
	}

	.add-staff-submit {
		display: flex;
	}

	.add-staff-submit .btn {
		width: 100%;
	}

	.staff-list {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
	}

	.staff-item {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-4);
		flex-wrap: wrap;
		padding: var(--space-3) var(--space-4);
		border-radius: var(--radius-panel);
		background: var(--color-canvas);
		border: 1px solid var(--color-border);
	}

	.staff-identity {
		display: flex;
		align-items: center;
		gap: 0.75rem;
		min-width: 0;
	}

	.staff-avatar {
		width: 40px;
		height: 40px;
		border-radius: 50%;
		background: var(--pastel-sky-bg);
		color: var(--pastel-sky-ink);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-weight: 700;
		flex-shrink: 0;
	}

	.staff-name {
		font-weight: 700;
		word-break: break-word;
	}

	.staff-sub {
		font-size: var(--text-xs);
		color: var(--color-ink-muted);
	}

	.staff-actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: wrap;
	}

	.role-select {
		width: auto;
		min-width: 148px;
	}
</style>
