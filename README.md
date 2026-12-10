# BK HOUSE

Application web de gestion d'appartements et de réservations, construite avec React, TypeScript, Tailwind CSS et Supabase.

## Stack technique

- **Frontend** : React 19 + TypeScript + Vite
- **UI** : Tailwind CSS v4 + lucide-react
- **Backend** : Supabase (PostgreSQL, Auth, Realtime) — schema : `gestappart`
- **Routing** : react-router-dom v6
- **Notifications** : react-hot-toast
- **Dates** : date-fns
- **Graphiques** : recharts

## Démarrage

### Prérequis

- Node.js ≥ 18
- npm ≥ 9

### Installation

```bash
cd d:\BK
npm install
```

### Développement

```bash
npm run dev
```

Ouvrir [http://localhost:5173](http://localhost:5173)

### Build production

```bash
npm run build
npm run preview
```

### Vérification TypeScript

```bash
npx tsc --noEmit
```

## Configuration Supabase

Le fichier `src/lib/supabase.ts` contient deux clients :
- `supabase` : pour toutes les opérations métier (schema `gestappart`)
- `supabaseAuth` : pour les opérations d'authentification (schema `public`)

**Projet Supabase** : `hskuuvuibtartgkaqqyc`  
**URL** : `https://hskuuvuibtartgkaqqyc.supabase.co`

## Structure du projet

```
d:\BK\
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── tsconfig.app.json
├── tsconfig.node.json
└── src/
    ├── main.tsx                    # Point d'entrée
    ├── App.tsx                     # Routes et providers
    ├── index.css                   # Tailwind CSS
    ├── vite-env.d.ts
    ├── lib/
    │   ├── supabase.ts             # Clients Supabase
    │   └── types.ts                # Interfaces TypeScript
    ├── contexts/
    │   └── AuthContext.tsx         # Auth + profil utilisateur
    ├── components/
    │   ├── Layout.tsx              # Sidebar + main layout
    │   ├── ProtectedRoute.tsx      # Garde de routes
    │   └── ui/
    │       ├── StatusBadge.tsx     # Badge de statut coloré
    │       ├── PageHeader.tsx      # En-tête de page
    │       ├── DataTable.tsx       # Tableau avec recherche/tri/pagination
    │       ├── Modal.tsx           # Dialog modal (portal)
    │       ├── ConfirmDialog.tsx   # Dialog de confirmation
    │       └── StatsCard.tsx       # Carte de statistiques
    └── pages/
        ├── Login.tsx               # Page de connexion
        ├── Dashboard.tsx           # Tableau de bord
        ├── calendar/
        │   └── CalendarPage.tsx    # Calendrier Gantt
        ├── apartments/
        │   ├── ApartmentList.tsx
        │   ├── ApartmentForm.tsx
        │   └── ApartmentDetail.tsx
        ├── reservations/
        │   ├── ReservationList.tsx
        │   ├── ReservationForm.tsx
        │   └── ReservationDetail.tsx
        ├── clients/
        │   ├── ClientList.tsx
        │   ├── ClientForm.tsx
        │   └── ClientDetail.tsx
        ├── invoices/
        │   ├── InvoiceList.tsx
        │   └── InvoiceDetail.tsx
        ├── payments/
        │   └── PaymentList.tsx
        ├── reports/
        │   ├── ReportsPage.tsx
        │   ├── OccupationReport.tsx
        │   ├── ReservationReport.tsx
        │   ├── RevenueReport.tsx
        │   └── UnpaidReport.tsx
        ├── users/
        │   ├── UserList.tsx
        │   └── UserForm.tsx
        └── settings/
            └── SettingsPage.tsx
```

## Rôles utilisateurs

| Rôle | Description | Accès |
|------|-------------|-------|
| `admin` | Administrateur | Toutes pages + gestion utilisateurs + paramètres |
| `agent_reservation` | Agent de réservation | Réservations, Clients, Calendrier, Rapports |
| `agent_caisse` | Agent de caisse | Paiements, Factures, Rapports |

## Schéma base de données (`gestappart`)

Tables principales :
- `profiles` — Utilisateurs (liés à `auth.users`)
- `apartments` — Appartements
- `clients` — Clients
- `reservations` — Réservations avec statut (pending → confirmed → in_progress → completed)
- `invoices` — Factures (draft → issued → partially_paid → paid)
- `payments` — Paiements et corrections
- `payment_schedules` — Échéanciers (séjours longue durée)
- `alerts` — Alertes (impayés, conflits, retards)
- `audit_logs` — Journaux d'audit
- `settings` — Paramètres de l'application
