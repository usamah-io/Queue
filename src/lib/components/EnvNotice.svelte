<script lang="ts">
	import { TriangleAlert } from '@lucide/svelte';
	import type { SupabaseEnvStatus } from '#lib/supabase/config.ts';

	interface Props {
		status: SupabaseEnvStatus;
		compact?: boolean;
	}

	let { status, compact = false }: Props = $props();
</script>

{#if !status.configured}
	<aside class="notice notice-error" role="alert" aria-live="polite">
		<div class="notice-title">
			<TriangleAlert size={18} aria-hidden="true" />
			<span>Konfigurasi Supabase belum lengkap</span>
		</div>
		<p>
			Aplikasi tetap berjalan, tetapi autentikasi dan data antrian dinonaktifkan sampai variabel
			berikut diisi di file <code>.env</code> (atau Environment Variables Vercel):
		</p>

		{#if status.missingPublicEnv.length > 0}
			<ul class="notice-list">
				{#each status.missingPublicEnv as envName (envName)}
					<li><code>{envName}</code> belum diisi</li>
				{/each}
			</ul>
		{/if}

		{#if status.invalidPublicEnv.length > 0}
			<ul class="notice-list">
				{#each status.invalidPublicEnv as issue (issue)}
					<li><code>{issue}</code></li>
				{/each}
			</ul>
		{/if}

		{#if !compact}
			<p>
				Salin <code>.env.example</code> menjadi <code>.env</code>, isi
				<code>PUBLIC_SUPABASE_URL</code> dan <code>PUBLIC_SUPABASE_PUBLISHABLE_KEY</code>
				(format <code>sb_publishable_...</code>), lalu muat ulang server.
			</p>
		{/if}
	</aside>
{:else if status.warnings.length > 0}
	<aside class="notice notice-warn" role="status">
		<div class="notice-title">
			<TriangleAlert size={18} aria-hidden="true" />
			<span>Peringatan format kunci Supabase</span>
		</div>
		<ul class="notice-list">
			{#each status.warnings as warning (warning)}
				<li>{warning}</li>
			{/each}
		</ul>
	</aside>
{/if}
