<script lang="ts">
	import type { Snippet } from 'svelte';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import {
		CalendarDays,
		House,
		LayoutGrid,
		LogOut,
		ShieldCheck,
		Ticket,
		UserCheck,
		X
	} from '@lucide/svelte';
	import InstallAppButton from '#lib/components/InstallAppButton.svelte';
	import type { NavManagedEvent, NavUserSummary } from '../../routes/+layout.server.ts';

	interface Props {
		userSummary: NavUserSummary | null;
		managedEvents: NavManagedEvent[];
		participantCount: number;
		children: Snippet;
	}

	let { userSummary, managedEvents, participantCount, children }: Props = $props();

	const isNavigating = $derived(Boolean(navigating.to));
	const pathname = $derived(page.url.pathname);
	let currentHash = $state('');

	$effect(() => {
		currentHash = page.url.hash;
	});

	$effect(() => {
		if (typeof window === 'undefined') return;
		const syncHash = () => {
			currentHash = window.location.hash;
		};
		syncHash();
		window.addEventListener('hashchange', syncHash);
		return () => {
			window.removeEventListener('hashchange', syncHash);
		};
	});

	afterNavigate(({ to }) => {
		if (typeof window === 'undefined') return;
		const nextHash = to?.url.hash ?? window.location.hash;
		currentHash = nextHash;

		if (to?.url.pathname === '/dashboard' && nextHash === '#antrian-saya') {
			requestAnimationFrame(() => {
				document
					.getElementById('antrian-saya')
					?.scrollIntoView({ behavior: 'smooth', block: 'start' });
			});
		}
	});

	const isAuthenticated = $derived(Boolean(userSummary));
	const isDashboardActive = $derived(
		pathname === '/dashboard' && currentHash !== '#antrian-saya'
	);
	const isAcaraActive = $derived(pathname.startsWith('/events/'));
	const isAntrianActive = $derived(
		pathname.startsWith('/e/') || (pathname === '/dashboard' && currentHash === '#antrian-saya')
	);
	const isBerandaActive = $derived(pathname === '/');

	function handleDashboardNavClick(event: MouseEvent) {
		if (pathname !== '/dashboard' || typeof window === 'undefined') return;
		event.preventDefault();
		if (window.location.hash) {
			try {
				replaceState('/dashboard', page.state);
			} catch {
				window.history.replaceState(window.history.state, '', '/dashboard');
			}
		}
		currentHash = '';
		window.scrollTo({ top: 0, behavior: 'smooth' });
	}

	function handleAntrianNavClick(event: MouseEvent) {
		if (pathname !== '/dashboard' || typeof window === 'undefined') return;
		event.preventDefault();
		if (window.location.hash !== '#antrian-saya') {
			try {
				replaceState('/dashboard#antrian-saya', page.state);
			} catch {
				window.history.replaceState(window.history.state, '', '/dashboard#antrian-saya');
			}
		}
		currentHash = '#antrian-saya';
		document
			.getElementById('antrian-saya')
			?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}
	const activeEventId = $derived(
		pathname.startsWith('/events/') ? pathname.split('/')[2] ?? null : null
	);
	const primaryManagedEvent = $derived(
		activeEventId
			? managedEvents.find((ev) => ev.id === activeEventId) ?? managedEvents[0] ?? null
			: managedEvents[0] ?? null
	);
	const initial = $derived(userSummary?.name.trim().charAt(0).toUpperCase() || 'Q');

	// Menu Profil khusus mobile (bottom sheet native <dialog> yang aksesibel via keyboard)
	let profileSheetEl = $state<HTMLDialogElement | null>(null);
	let profileSheetOpen = $state(false);
	let confirmingSignOut = $state(false);

	function openProfileSheet() {
		confirmingSignOut = false;
		profileSheetOpen = true;
		profileSheetEl?.showModal();
	}

	function closeProfileSheet() {
		confirmingSignOut = false;
		profileSheetOpen = false;
		if (profileSheetEl?.open) {
			profileSheetEl.close();
		}
	}

	function handleSheetBackdropClick(event: MouseEvent) {
		if (event.target === profileSheetEl) {
			closeProfileSheet();
		}
	}
</script>

{#if isNavigating}
	<div class="nav-progress" role="progressbar" aria-label="Memuat halaman" aria-busy="true">
		<div class="nav-progress-bar"></div>
	</div>
{/if}

{#if isAuthenticated && userSummary}
	<div class="authed-shell">
		<!-- Sidebar desktop (ref #1 & #5: solid hangat, tanpa blur/gradient) -->
		<aside class="sidebar" aria-label="Navigasi samping">
			<div class="sidebar-top">
				<a class="brand" href="/dashboard">
					<span class="brand-mark" aria-hidden="true">Q</span>
					<span class="brand-text">
						<strong>Queue</strong>
						<small>Antrian Interview</small>
					</span>
				</a>

				<nav class="sidebar-nav" aria-label="Menu utama">
					<a
						class="side-link"
						href="/dashboard"
						aria-current={isDashboardActive ? 'page' : undefined}
						onclick={handleDashboardNavClick}
					>
						<LayoutGrid size={18} aria-hidden="true" />
						<span>Dashboard</span>
					</a>

					<a
						class="side-link"
						href="/dashboard#antrian-saya"
						aria-current={isAntrianActive ? 'page' : undefined}
						onclick={handleAntrianNavClick}
					>
						<Ticket size={18} aria-hidden="true" />
						<span>Antrian Saya</span>
						{#if participantCount > 0}
							<span class="side-count">{participantCount}</span>
						{/if}
					</a>

					<a class="side-link" href="/" aria-current={isBerandaActive ? 'page' : undefined}>
						<House size={18} aria-hidden="true" />
						<span>Beranda</span>
					</a>
				</nav>

				{#if managedEvents.length > 0}
					<div class="sidebar-section">
						<div class="sidebar-section-label">Acara Dikelola</div>
						<nav class="sidebar-nav" aria-label="Acara yang dikelola">
							{#each managedEvents as ev (ev.id)}
								<a
									class="side-link side-event"
									href="/events/{ev.id}"
									aria-current={pathname === `/events/${ev.id}` ? 'page' : undefined}
								>
									{#if ev.role === 'admin'}
										<ShieldCheck size={16} aria-hidden="true" />
									{:else}
										<UserCheck size={16} aria-hidden="true" />
									{/if}
									<span class="side-event-name">{ev.name}</span>
									<span
										class="side-dot"
										class:side-dot-open={ev.status === 'open'}
										aria-label={ev.status === 'open' ? 'Dibuka' : 'Ditutup'}
									></span>
								</a>
							{/each}
						</nav>
					</div>
				{/if}
			</div>

			<div class="sidebar-footer">
				<InstallAppButton fullWidth />

				<div class="user-card">
					{#if userSummary.avatarUrl}
						<img
							class="user-avatar"
							src={userSummary.avatarUrl}
							alt={userSummary.name}
							referrerpolicy="no-referrer"
						/>
					{:else}
						<span class="user-avatar" aria-hidden="true">{initial}</span>
					{/if}
					<div class="user-meta">
						<span class="user-name">{userSummary.name}</span>
						<span class="user-email">{userSummary.email}</span>
					</div>
				</div>

				<form method="POST" action="/dashboard?/signout">
					<button type="submit" class="btn btn-soft signout-btn">
						<LogOut size={16} aria-hidden="true" />
						<span>Keluar</span>
					</button>
				</form>
			</div>
		</aside>

		<div class="workspace-column">
			<!-- Header ringkas khusus ponsel -->
			<header class="mobile-header">
				<a class="brand" href="/dashboard">
					<span class="brand-mark" aria-hidden="true">Q</span>
					<strong>Queue</strong>
				</a>

				<div class="mobile-header-actions">
					<InstallAppButton compactOnMobile />
					<button
						type="button"
						class="profile-trigger"
						aria-label="Buka menu profil"
						aria-haspopup="dialog"
						aria-expanded={profileSheetOpen}
						onclick={openProfileSheet}
					>
						{#if userSummary.avatarUrl}
							<img
								class="profile-trigger-avatar"
								src={userSummary.avatarUrl}
								alt=""
								aria-hidden="true"
								referrerpolicy="no-referrer"
							/>
						{:else}
							<span class="profile-trigger-avatar" aria-hidden="true">{initial}</span>
						{/if}
						<span class="profile-trigger-label">Profil</span>
					</button>
				</div>
			</header>

			<main class="workspace-main">
				{@render children()}
			</main>
		</div>

		<!-- Bottom tab bar ponsel (target sentuh >= 44px, sadar peran) -->
		<nav class="bottom-nav" aria-label="Navigasi bawah" data-sveltekit-preload-data="tap">
			<a
				class="bottom-tab"
				href="/dashboard"
				aria-current={isDashboardActive ? 'page' : undefined}
				onclick={handleDashboardNavClick}
			>
				<LayoutGrid size={20} aria-hidden="true" />
				<span>Dashboard</span>
			</a>

			{#if primaryManagedEvent}
				<a
					class="bottom-tab"
					href="/events/{primaryManagedEvent.id}"
					aria-current={isAcaraActive ? 'page' : undefined}
				>
					<CalendarDays size={20} aria-hidden="true" />
					<span>Acara</span>
				</a>
			{/if}

			<a
				class="bottom-tab"
				href="/dashboard#antrian-saya"
				aria-current={isAntrianActive ? 'page' : undefined}
				onclick={handleAntrianNavClick}
			>
				<Ticket size={20} aria-hidden="true" />
				<span>Antrian</span>
			</a>

			<a class="bottom-tab" href="/" aria-current={isBerandaActive ? 'page' : undefined}>
				<House size={20} aria-hidden="true" />
				<span>Beranda</span>
			</a>
		</nav>

		<!-- Bottom Sheet Menu Profil (khusus mobile, mendukung keyboard & Escape) -->
		<dialog
			bind:this={profileSheetEl}
			class="profile-sheet"
			aria-labelledby="profile-sheet-title"
			onclick={handleSheetBackdropClick}
			onclose={() => {
				profileSheetOpen = false;
				confirmingSignOut = false;
			}}
		>
			<div class="profile-sheet-inner">
				<div class="sheet-handle" aria-hidden="true"></div>

				<div class="row-between">
					<h2 id="profile-sheet-title" class="sheet-title">Profil</h2>
					<button
						type="button"
						class="btn btn-soft btn-icon"
						aria-label="Tutup menu profil"
						onclick={closeProfileSheet}
					>
						<X size={18} aria-hidden="true" />
					</button>
				</div>

				<div class="sheet-user-box">
					{#if userSummary.avatarUrl}
						<img
							class="sheet-user-avatar"
							src={userSummary.avatarUrl}
							alt={userSummary.name}
							referrerpolicy="no-referrer"
						/>
					{:else}
						<span class="sheet-user-avatar" aria-hidden="true">{initial}</span>
					{/if}
					<div class="sheet-user-meta">
						<strong class="sheet-user-name">{userSummary.name}</strong>
						<span class="sheet-user-email">{userSummary.email}</span>
					</div>
				</div>

				{#if confirmingSignOut}
					<div class="sheet-confirm stack-sm" role="alert">
						<p class="sheet-confirm-text">
							Yakin ingin keluar dari akun Google Anda di perangkat ini?
						</p>
						<div class="sheet-confirm-actions">
							<button
								type="button"
								class="btn btn-secondary"
								onclick={() => (confirmingSignOut = false)}
							>
								Batal
							</button>
							<form method="POST" action="/dashboard?/signout" style="flex: 1;">
								<button type="submit" class="btn btn-danger sheet-full-btn">
									<LogOut size={16} aria-hidden="true" />
									<span>Ya, Keluar</span>
								</button>
							</form>
						</div>
					</div>
				{:else}
					<button
						type="button"
						class="btn btn-danger-soft sheet-full-btn"
						onclick={() => (confirmingSignOut = true)}
					>
						<LogOut size={17} aria-hidden="true" />
						<span>Keluar</span>
					</button>
				{/if}
			</div>
		</dialog>
	</div>
{:else}
	<div class="public-shell">
		<header class="public-header">
			<div class="public-header-inner">
				<a class="brand" href="/" aria-label="Queue — Beranda">
					<span class="brand-mark" aria-hidden="true">Q</span>
					<strong>Queue</strong>
				</a>

				<div class="public-header-actions">
					<InstallAppButton compactOnMobile />
				</div>
			</div>
		</header>

		<main class="public-main">
			{@render children()}
		</main>
	</div>
{/if}

<style>
	/* Indikator navigasi tipis (solid, tanpa gradient/glow) */
	.nav-progress {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		height: 3px;
		z-index: 100;
		background: var(--color-brand-soft);
		overflow: hidden;
		pointer-events: none;
	}

	.nav-progress-bar {
		height: 100%;
		width: 42%;
		background: var(--color-brand);
		animation: nav-slide 1.05s ease-in-out infinite;
	}

	@keyframes nav-slide {
		0% {
			transform: translateX(-100%);
		}
		100% {
			transform: translateX(340%);
		}
	}

	/* Brand */
	.brand {
		display: inline-flex;
		align-items: center;
		gap: 0.65rem;
		font-size: 1.05rem;
		color: var(--color-ink);
		min-height: var(--touch-min);
		white-space: nowrap;
		flex-shrink: 0;
	}

	.brand-mark {
		width: 36px;
		height: 36px;
		border-radius: 12px;
		background: var(--color-brand);
		color: #ffffff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-weight: 800;
		font-size: 1rem;
		flex-shrink: 0;
	}

	.brand-text {
		display: flex;
		flex-direction: column;
		line-height: 1.15;
	}

	.brand-text small {
		font-size: 0.74rem;
		color: var(--color-ink-muted);
		font-weight: 500;
	}

	/* Public shell (belum login) */
	.public-shell {
		width: 100%;
		max-width: 100%;
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		overflow-x: clip;
	}

	.public-header {
		position: sticky;
		top: 0;
		z-index: 20;
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-border);
	}

	.public-header-inner {
		max-width: var(--content-max-width);
		margin: 0 auto;
		padding: 0.65rem 1rem;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: nowrap;
	}

	.public-header-actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-shrink: 0;
	}

	.public-main {
		width: 100%;
		max-width: var(--content-max-width);
		margin: 0 auto;
		padding: 1.15rem 1rem calc(2rem + env(safe-area-inset-bottom, 0px));
		flex: 1;
	}

	/* Authenticated shell (mobile-first) */
	.authed-shell {
		width: 100%;
		max-width: 100%;
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		overflow-x: clip;
	}

	.sidebar {
		display: none;
	}

	.mobile-header {
		position: sticky;
		top: 0;
		z-index: 20;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		flex-wrap: nowrap;
		padding: 0.65rem 1rem;
		background: var(--color-surface);
		border-bottom: 1px solid var(--color-border);
	}

	.mobile-header-actions {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		flex-wrap: nowrap;
		flex-shrink: 0;
	}

	.profile-trigger {
		display: inline-flex;
		align-items: center;
		gap: 0.45rem;
		min-height: var(--touch-min);
		min-width: var(--touch-min);
		padding: 0.3rem 0.75rem 0.3rem 0.35rem;
		border-radius: var(--radius-pill);
		border: 1px solid var(--color-border);
		background: var(--color-surface-warm);
		color: var(--color-ink);
		font-size: var(--text-sm);
		font-weight: 600;
		white-space: nowrap;
		flex-shrink: 0;
		cursor: pointer;
		transition: background-color 140ms ease;
	}

	.profile-trigger:hover {
		background: var(--color-surface-hover);
	}

	.profile-trigger:focus-visible {
		outline: 2px solid var(--color-ink);
		outline-offset: 2px;
	}

	.profile-trigger-avatar {
		width: 30px;
		height: 30px;
		border-radius: 50%;
		object-fit: cover;
		background: var(--color-brand);
		color: #ffffff;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 0.82rem;
		font-weight: 700;
		flex-shrink: 0;
	}

	.profile-trigger-label {
		line-height: 1;
	}

	/* Bottom sheet profil khusus mobile */
	dialog.profile-sheet {
		width: 100vw;
		max-width: 100vw;
		margin: auto 0 0;
		padding: 0;
		border: 0;
		border-top: 1px solid var(--color-border);
		border-radius: var(--radius-card-lg) var(--radius-card-lg) 0 0;
		background: var(--color-surface);
		color: var(--color-ink);
		box-shadow: var(--shadow-modal);
	}

	dialog.profile-sheet::backdrop {
		background: rgba(28, 25, 23, 0.48);
	}

	.profile-sheet-inner {
		padding: 0.75rem 1.25rem calc(1.35rem + env(safe-area-inset-bottom, 0px));
		display: flex;
		flex-direction: column;
		gap: var(--space-4);
	}

	.sheet-handle {
		width: 40px;
		height: 4px;
		border-radius: var(--radius-pill);
		background: var(--color-border-strong);
		margin: 0 auto;
	}

	.sheet-title {
		font-size: var(--text-lg);
	}

	.sheet-user-box {
		display: flex;
		align-items: center;
		gap: 0.85rem;
		padding: var(--space-4);
		border-radius: var(--radius-panel);
		background: var(--color-canvas);
		border: 1px solid var(--color-border);
	}

	.sheet-user-avatar {
		width: 48px;
		height: 48px;
		border-radius: 50%;
		object-fit: cover;
		background: var(--color-brand-soft);
		color: var(--color-brand-ink);
		display: inline-flex;
		align-items: center;
		justify-content: center;
		font-size: 1.1rem;
		font-weight: 800;
		flex-shrink: 0;
	}

	.sheet-user-meta {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 0.15rem;
	}

	.sheet-user-name {
		font-size: var(--text-base);
		line-height: 1.3;
		overflow-wrap: anywhere;
	}

	.sheet-user-email {
		font-size: var(--text-sm);
		color: var(--color-ink-muted);
		overflow-wrap: anywhere;
	}

	.sheet-full-btn {
		width: 100%;
		min-height: 48px;
	}

	.sheet-confirm {
		padding: var(--space-4);
		border-radius: var(--radius-panel);
		background: var(--color-danger-bg);
		border: 1px solid var(--color-danger-border);
		color: var(--color-danger-ink);
	}

	.sheet-confirm-text {
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.sheet-confirm-actions {
		display: flex;
		align-items: center;
		gap: var(--space-3);
	}

	.workspace-column {
		flex: 1;
		width: 100%;
		max-width: 100%;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	.workspace-main {
		width: 100%;
		max-width: var(--content-max-width);
		min-width: 0;
		margin: 0 auto;
		padding: 1.25rem 1rem calc(var(--bottom-bar-height) + 1.75rem + env(safe-area-inset-bottom, 0px));
		flex: 1;
	}

	/* Bottom tab bar ponsel */
	.bottom-nav {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		z-index: 30;
		width: 100%;
		max-width: 100vw;
		min-height: calc(var(--bottom-bar-height) + env(safe-area-inset-bottom, 0px));
		background: var(--color-surface);
		border-top: 1px solid var(--color-border);
		padding: 0.35rem 0.4rem calc(0.35rem + env(safe-area-inset-bottom, 0px));
		display: flex;
		align-items: center;
		justify-content: space-around;
		gap: 0.2rem;
	}

	.bottom-tab {
		flex: 1 1 0;
		min-width: 0;
		min-height: var(--touch-min);
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 0.2rem;
		padding: 0.35rem 0.25rem;
		border-radius: 14px;
		font-size: 0.74rem;
		font-weight: 600;
		color: var(--color-ink-muted);
		overflow: hidden;
		transition:
			background-color 140ms ease,
			color 140ms ease;
	}

	.bottom-tab span {
		max-width: 100%;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.bottom-tab[aria-current='page'] {
		background: var(--color-surface-warm);
		color: var(--color-ink);
	}

	/* Desktop layout (>= 900px): sidebar kiri + konten utama lega */
	@media (min-width: 900px) {
		.public-header-inner {
			padding: 0.75rem 1.25rem;
			gap: 1rem;
		}

		.public-main {
			padding: 1.5rem 1.25rem 3rem;
		}

		.authed-shell {
			flex-direction: row;
		}

		.mobile-header,
		.bottom-nav {
			display: none;
		}

		.sidebar {
			position: sticky;
			top: 0;
			height: 100dvh;
			width: var(--sidebar-width);
			flex-shrink: 0;
			background: var(--color-surface-warm);
			border-right: 1px solid var(--color-border);
			padding: 1.25rem 1rem;
			display: flex;
			flex-direction: column;
			justify-content: space-between;
			gap: 1.25rem;
			overflow-y: auto;
		}

		.sidebar-top {
			display: flex;
			flex-direction: column;
			gap: 1.25rem;
		}

		.sidebar-nav {
			display: flex;
			flex-direction: column;
			gap: 0.25rem;
		}

		.side-link {
			display: flex;
			align-items: center;
			gap: 0.65rem;
			min-height: var(--touch-min);
			padding: 0.5rem 0.85rem;
			border-radius: 14px;
			font-size: var(--text-sm);
			font-weight: 600;
			color: var(--color-ink-muted);
			transition:
				background-color 140ms ease,
				color 140ms ease;
		}

		.side-link:hover {
			background: var(--color-surface-hover);
			color: var(--color-ink);
		}

		.side-link[aria-current='page'] {
			background: var(--color-surface);
			color: var(--color-ink);
			box-shadow: var(--shadow-card);
		}

		.side-count {
			margin-left: auto;
			padding: 0.12rem 0.5rem;
			border-radius: var(--radius-pill);
			background: var(--color-surface);
			border: 1px solid var(--color-border);
			font-size: 0.72rem;
			color: var(--color-ink);
		}

		.sidebar-section {
			display: flex;
			flex-direction: column;
			gap: 0.4rem;
		}

		.sidebar-section-label {
			padding: 0 0.85rem;
			font-size: 0.72rem;
			font-weight: 700;
			text-transform: uppercase;
			letter-spacing: 0.05em;
			color: var(--color-ink-subtle);
		}

		.side-event-name {
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
			flex: 1;
		}

		.side-dot {
			width: 8px;
			height: 8px;
			border-radius: 50%;
			background: var(--color-border-strong);
			flex-shrink: 0;
		}

		.side-dot-open {
			background: var(--color-brand);
		}

		.sidebar-footer {
			display: flex;
			flex-direction: column;
			gap: 0.65rem;
			padding-top: 0.85rem;
			border-top: 1px solid var(--color-border);
		}

		.user-card {
			display: flex;
			align-items: center;
			gap: 0.65rem;
			padding: 0.55rem 0.6rem;
			border-radius: 16px;
			background: var(--color-surface);
			border: 1px solid var(--color-border);
		}

		.user-avatar {
			width: 36px;
			height: 36px;
			border-radius: 50%;
			object-fit: cover;
			background: var(--color-brand-soft);
			color: var(--color-brand-ink);
			display: inline-flex;
			align-items: center;
			justify-content: center;
			font-weight: 700;
			font-size: 0.9rem;
			flex-shrink: 0;
		}

		.user-meta {
			min-width: 0;
			display: flex;
			flex-direction: column;
			line-height: 1.25;
		}

		.user-name {
			font-size: 0.84rem;
			font-weight: 700;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.user-email {
			font-size: 0.73rem;
			color: var(--color-ink-muted);
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		.signout-btn {
			width: 100%;
			justify-content: flex-start;
			padding-inline: 0.85rem;
			background: var(--color-surface);
			border: 1px solid var(--color-border);
		}

		.workspace-main {
			padding: 2rem 2rem 3rem;
		}
	}
</style>
