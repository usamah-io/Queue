export type Json =
	| string
	| number
	| boolean
	| null
	| { [key: string]: Json | undefined }
	| Json[];

export type EventStatus = 'open' | 'closed';

export type EventMemberRole = 'admin' | 'interviewer';

export type QueueEntryStatus =
	| 'waiting'
	| 'called'
	| 'in_progress'
	| 'done'
	| 'skipped'
	| 'cancelled';

export type ProfileRow = {
	id: string;
	full_name: string;
	display_name: string;
	created_at: string;
};

export type EventRow = {
	id: string;
	code: string;
	name: string;
	status: EventStatus;
	created_by: string | null;
	created_at: string;
};

export type PublicEventLookup = {
	id: string;
	name: string;
	status: EventStatus;
};

export type EventMemberRow = {
	event_id: string;
	user_id: string;
	role: EventMemberRole;
	created_at: string;
};

export type RoomRow = {
	id: string;
	event_id: string;
	name: string;
	default_meet_link?: string | null;
	created_at: string;
};

export type StaffRoomRow = {
	id: string;
	event_id: string;
	name: string;
	default_meet_link: string | null;
	created_at: string;
};

export type QueueEntryRow = {
	id: string;
	event_id: string;
	user_id: string;
	number: number;
	display_name: string;
	status: QueueEntryStatus;
	room_id: string | null;
	checked_in_at: string;
	called_at: string | null;
	started_at: string | null;
	finished_at: string | null;
	hidden_by_participant_at?: string | null;
};

export type EntryLinkRow = {
	entry_id: string;
	meet_link: string;
	updated_by: string | null;
	updated_at: string;
};

export type Database = {
	public: {
		Tables: {
			profiles: {
				Row: ProfileRow;
				Insert: {
					id: string;
					full_name?: string;
					display_name: string;
					created_at?: string;
				};
				Update: {
					id?: string;
					full_name?: string;
					display_name?: string;
					created_at?: string;
				};
				Relationships: [];
			};
			events: {
				Row: EventRow;
				Insert: {
					id?: string;
					code: string;
					name: string;
					status?: EventStatus;
					created_by?: string | null;
					created_at?: string;
				};
				Update: {
					id?: string;
					code?: string;
					name?: string;
					status?: EventStatus;
					created_by?: string | null;
					created_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'events_created_by_fkey';
						columns: ['created_by'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					}
				];
			};
			event_members: {
				Row: EventMemberRow;
				Insert: {
					event_id: string;
					user_id: string;
					role: EventMemberRole;
					created_at?: string;
				};
				Update: {
					event_id?: string;
					user_id?: string;
					role?: EventMemberRole;
					created_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'event_members_event_id_fkey';
						columns: ['event_id'];
						isOneToOne: false;
						referencedRelation: 'events';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'event_members_user_id_fkey';
						columns: ['user_id'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					}
				];
			};
			rooms: {
				Row: RoomRow;
				Insert: {
					id?: string;
					event_id: string;
					name: string;
					default_meet_link?: string | null;
					created_at?: string;
				};
				Update: {
					id?: string;
					event_id?: string;
					name?: string;
					default_meet_link?: string | null;
					created_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'rooms_event_id_fkey';
						columns: ['event_id'];
						isOneToOne: false;
						referencedRelation: 'events';
						referencedColumns: ['id'];
					}
				];
			};
			queue_entries: {
				Row: QueueEntryRow;
				Insert: {
					id?: string;
					event_id: string;
					user_id: string;
					number: number;
					display_name: string;
					status?: QueueEntryStatus;
					room_id?: string | null;
					checked_in_at?: string;
					called_at?: string | null;
					started_at?: string | null;
					finished_at?: string | null;
					hidden_by_participant_at?: string | null;
				};
				Update: {
					id?: string;
					event_id?: string;
					user_id?: string;
					number?: number;
					display_name?: string;
					status?: QueueEntryStatus;
					room_id?: string | null;
					checked_in_at?: string;
					called_at?: string | null;
					started_at?: string | null;
					finished_at?: string | null;
					hidden_by_participant_at?: string | null;
				};
				Relationships: [
					{
						foreignKeyName: 'queue_entries_event_id_fkey';
						columns: ['event_id'];
						isOneToOne: false;
						referencedRelation: 'events';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'queue_entries_user_id_fkey';
						columns: ['user_id'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'queue_entries_room_id_fkey';
						columns: ['room_id'];
						isOneToOne: false;
						referencedRelation: 'rooms';
						referencedColumns: ['id'];
					}
				];
			};
			entry_links: {
				Row: EntryLinkRow;
				Insert: {
					entry_id: string;
					meet_link: string;
					updated_by?: string | null;
					updated_at?: string;
				};
				Update: {
					entry_id?: string;
					meet_link?: string;
					updated_by?: string | null;
					updated_at?: string;
				};
				Relationships: [
					{
						foreignKeyName: 'entry_links_entry_id_fkey';
						columns: ['entry_id'];
						isOneToOne: true;
						referencedRelation: 'queue_entries';
						referencedColumns: ['id'];
					},
					{
						foreignKeyName: 'entry_links_updated_by_fkey';
						columns: ['updated_by'];
						isOneToOne: false;
						referencedRelation: 'profiles';
						referencedColumns: ['id'];
					}
				];
			};
		};
		Views: Record<string, never>;
		Functions: {
			create_event: {
				Args: {
					name: string;
				};
				Returns: EventRow;
			};
			check_in: {
				Args: {
					event_code: string;
				};
				Returns: QueueEntryRow;
			};
			call_next: {
				Args: {
					event_id: string;
					room_id?: string | null;
				};
				Returns: QueueEntryRow[];
			};
			set_entry_status: {
				Args: {
					entry_id: string;
					new_status: QueueEntryStatus;
					room_id?: string | null;
				};
				Returns: QueueEntryRow;
			};
			cancel_my_entry: {
				Args: {
					entry_id: string;
				};
				Returns: QueueEntryRow;
			};
			hide_my_queue_entry: {
				Args: {
					entry_id: string;
				};
				Returns: QueueEntryRow;
			};
			clear_my_queue_history: {
				Args: Record<string, never>;
				Returns: number;
			};
			assign_meet_link: {
				Args: {
					entry_id: string;
					link: string;
				};
				Returns: EntryLinkRow;
			};
			delete_event_data: {
				Args: {
					event_id: string;
				};
				Returns: boolean;
			};
			add_event_member_by_email: {
				Args: {
					event_id: string;
					member_email: string;
					member_role?: EventMemberRole;
				};
				Returns: EventMemberRow;
			};
			get_event_by_code: {
				Args: {
					event_code: string;
				};
				Returns: PublicEventLookup[];
			};
			get_event_rooms_for_staff: {
				Args: {
					event_id: string;
				};
				Returns: StaffRoomRow[];
			};
		};
		Enums: Record<string, never>;
		CompositeTypes: Record<string, never>;
	};
};

export type PublicTableName = keyof Database['public']['Tables'];

export type Tables<T extends PublicTableName> = Database['public']['Tables'][T]['Row'];
export type TablesInsert<T extends PublicTableName> = Database['public']['Tables'][T]['Insert'];
export type TablesUpdate<T extends PublicTableName> = Database['public']['Tables'][T]['Update'];
