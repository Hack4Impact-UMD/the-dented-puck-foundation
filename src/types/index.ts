export type Role = "global-admin" | "super-admin" | "team-staff" | "player" | "contact";
export type Status = "inactive" | "active" | "suspended" | "pending";
export type ConversationType = "group" | "dm";
export type MessageType = "text";
export type NotificationType = "message" | "invitation" | "event" | "rsvp" | "team-update" | "system";
export type UserChannels = {
  adminChannel: ConversationWithId | null;
  teamChannel: ConversationWithId | null;
};
export type Channel = {
  id: string;
  conversationId: string;
  name: string;
  hasMessage: boolean;
  lastSender: string;
  lastMessage: string;
  updatedAt: number;
  unread: number;
};
export type UserReadStamp = Date;




export interface User {
  role: Role;
  name: string;
  region: string;
  age: number;
  email: string;
  phoneNumber: string;
  birthDate: Date;
  usaHockeyNumber: number;
  allowLocation: boolean;
  linkedPlayerId?: string; //for contacts
  notifications: string[];
}

export type ShortUserInfo = {
  userId: string;
  name: string;
  role: Role;
};

export interface Team {
  region: string;
  regionId?: number;
  reigonId?: number;
  name: string;
  supervisorId: string;
  status: Status;
  wins: number;
  losses: number;
  ageRange?: string;
}

export interface UserToTeam {
  userId: string;
  teamId: string;
  status: Status;
  invitationId?: string; // set when joined through an invite, checked by the rules
}

export interface Event {
  region: string;
  teamIds: string[];
  title: string;
  startTime: Date;
  endTime: Date;
  location: string;
  result?: string;
  notes: string;
}

export interface RSVP {
  response: string;
  userId: string;
}

export interface Conversation {
  teamId?: string;
  type: ConversationType;
  participantIds: string[];
  channelKind?: "admins" | "team";
  lastMessageAt: Date | null;
  lastMessageSenderId: string | null;
  lastMessageText: string | null;
  createdAt: Date;
  lastMessage?: { id: string; text: string; senderId: string; timeSent: Date; deletedAt?: Date };
}

export interface ConversationState {
  lastReadAt: UserReadStamp;
}

export interface Message {
  conversationId: string;
  type: MessageType;
  text: string;
  senderId: string;
  timeSent: Date;
  editedAt?: Date;
  deletedAt?: Date; 
}

export interface Region {
  regionId: number;
  city: string;
  state?: string;
  country: string;
  lat: number;
  lon: number;
}

export interface Invitation {
  invitedBy: string;
  status: Status;
  teamId: string;
  teamName: string;
}

export interface Notification {
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  relatedId?: string;
  teamId?: string;
  unreadCount?: number;
  read: boolean;
  createdAt: Date;
  updatedAt: Date;
  readAt: Date | null;
}

// FRONTEND MODELS WITH FIRESTORE IDs

export interface UserWithId extends User {
  id: string;
}

export interface TeamWithId extends Team {
  id: string;
}

export interface UserToTeamWithId extends UserToTeam {
  id: string;
}

export interface EventWithId extends Event {
  id: string;
}

export interface ConversationWithId extends Conversation {
  id: string;
}

export interface MessageWithId extends Message {
  id: string;
}

export interface RSVPWithId {
  id: string;
}

export interface InvitationWithId extends Invitation {
  id: string;
}

export interface NotificationWithId extends Notification {
  id: string;
}