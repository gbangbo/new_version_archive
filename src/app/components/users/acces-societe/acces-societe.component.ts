import {Component, OnInit} from '@angular/core';
import {CommonModule} from '@angular/common';
import {FormsModule} from '@angular/forms';
import {NzToolTipModule} from 'ng-zorro-antd/tooltip';
import Swal from 'sweetalert2';

import {CardComponent} from '../../../shared/components/ui/card/card.component';
import {FeatherIconComponent} from '../../../shared/components/ui/feather-icon/feather-icon.component';
import {Authorization} from '../../../protect/authorization.service';
import {HttpService} from '../../../core/http.service';
import {environment} from '../../../../environments/environment';

interface Compte {
    uid: string;
    nom: string;
    email: string;
    role: string;
    service: string;
    actif: boolean;
}

interface Societe {
    uid: string;
    raison: string;
    code: string;
    actif: boolean;
    enfants: Societe[];
}

/** Une société accordée à un compte, telle que l'onglet « déjà attribuées » la montre. */
interface Accordee {
    societe: Societe;
    /** uid de la ligne d'accès, si le serveur le donne. */
    ligne: string;
}

interface Attribution {
    compte: Compte;
    societes: Accordee[];
}

/**
 * ══ ACCÈS SOCIÉTÉ ═══════════════════════════════════════════════════════════
 *
 * Même présentation que « Rôle & menus » : les comptes à gauche, les sociétés
 * à droite. On choisit un compte, on coche les sociétés auxquelles il a droit,
 * on enregistre.
 *
 * Les sociétés forment un arbre (une maison mère et ses filiales), comme dans
 * l'écran Entité ▸ Société : il est repris tel quel ici, à plat on ne saurait
 * plus quelle société appartient à quel groupe.
 *
 * Endpoints :
 *   GET  auth/:liste-des-comptes?idsociete=&idpersonnel=  → les comptes
 *   GET  auth/:savesociete?code_societe=                  → l'arbre des sociétés
 *   GET  auth/:save-acces-societe?idusers=&idsociete=     → les accès du compte
 *   POST auth/:save-acces-societe                         → 1 créer, 3 supprimer
 *
 * À la différence de « Rôle & menus », le point d'entrée ne connaît pas la
 * mise à jour en masse : il traite **un couple (compte, société) à la fois**.
 * L'enregistrement poste donc la différence, une requête par case changée, et
 * rend compte de ce qui est passé et de ce qui a échoué.
 */
@Component({
    selector: 'app-acces-societe',
    imports: [CommonModule, FormsModule, NzToolTipModule, CardComponent, FeatherIconComponent],
    templateUrl: './acces-societe.component.html',
    styleUrl: './acces-societe.component.scss',
})
export class AccesSocieteComponent implements OnInit {

    private users: any = {};

    isloadingComptes = false;
    isloadingSocietes = false;
    isloadingAcces = false;
    isSaving = false;
    erreur = '';

    // ── Volet gauche ─────────────────────────────────────────
    comptes: Compte[] = [];
    rechercheCompte = '';
    compteSelectionne: Compte | null = null;

    // ── Volet droit ──────────────────────────────────────────
    arbre: Societe[] = [];
    rechercheSociete = '';

    /** uid des sociétés repliées. Tout est déplié au départ : on vient cocher. */
    private replies = new Set<string>();
    /** Repli de la ligne chapeau, qui porte tout l'arbre. */
    racineRepliee = false;

    /** uid des sociétés cochées pour le compte courant. */
    coches = new Set<string>();
    /** L'état au chargement : c'est lui qui donne la différence à poster. */
    private initial = new Set<string>();

    /**
     * Résolue quand l'arbre des sociétés est chargé : sans lui, impossible de
     * reconnaître une société dans la réponse du serveur.
     */
    private arbrePret: Promise<void> = Promise.resolve();

    // ── Onglets ───────────────────────────────────────
    /** 'comptes' : on attribue. 'attribues' : on voit ce qui l'est déjà. */
    vue: 'comptes' | 'attribues' = 'comptes';

    isloadingAttributions = false;
    attributions: Attribution[] = [];
    /** Champ et non getter : un getter qui reconstruit sa liste à chaque
     *  détection de changement rend les boutons incliquables. */
    attributionsFiltrees: Attribution[] = [];
    rechercheAttribution = '';
    private attributionsChargees = false;
    /** `compte|societe` du retrait en cours. */
    private retraitEnCours = '';

    constructor(private autor: Authorization, private httService: HttpService) {
    }

    ngOnInit(): void {
        window.scrollTo({top: 0, behavior: 'smooth'});
        this.users = this.autor.getInfosUsers();
        this.chargerComptes();
        this.arbrePret = this.chargerSocietes();
    }

    private get idsociete(): string {
        return this.users?.datasociete?.uid || this.users?.uidsociete || '';
    }

    private get token(): string {
        return this.users?.access_token || '';
    }

    // ── Chargement ───────────────────────────────────────────

    chargerComptes(): void {
        this.isloadingComptes = true;
        this.httService.getData(
            `${environment.api_url}auth/:liste-des-comptes?idsociete=${this.idsociete}&idpersonnel=`,
            false, this.token
        ).toPromise()
            .then((res: any) => {
                this.isloadingComptes = false;
                if (!(res?.body?.status || res?.body?.success)) return;

                this.comptes = (res.body.data || []).map((e: any) => ({
                    // L'identifiant attendu par l'API est celui du COMPTE, pas
                    // celui du personnel : `datausers` quand la réponse le porte.
                    uid: e?.datausers?.uid || e?.uid || '',
                    nom: `${e?.datapersonnel?.nom || ''} ${e?.datapersonnel?.prenom || ''}`.trim(),
                    email: e?.datapersonnel?.emailAgent || e?.email || '',
                    role: e?.datarole?.libelle_role || e?.datausers?.dataroles?.libelle_role || '',
                    service: e?.datausers?.dataservice?.libelle || '',
                    actif: e?.is_active !== false,
                })).filter((c: Compte) => c.uid);
            })
            .catch(() => {
                this.isloadingComptes = false;
                this.erreur = 'Chargement des comptes impossible.';
            });
    }

    chargerSocietes(): Promise<void> {
        this.isloadingSocietes = true;
        return this.httService.getData(
            `${environment.api_url}auth/:savesociete?code_societe=`,
            false, this.token
        ).toPromise()
            .then((res: any) => {
                this.isloadingSocietes = false;
                if (!(res?.body?.status || res?.body?.success)) return;
                this.arbre = this.mapper(res.body.data || []);
            })
            .catch(() => {
                this.isloadingSocietes = false;
                this.erreur = 'Chargement des sociétés impossible.';
            });
    }

    /**
     * L'API rend les filiales dans `children`, et classe par `lft` (ordre de
     * l'arbre). Même lecture que l'écran Entité ▸ Société, y compris le
     * `actif` inversé : la liste y affiche « Actif » quand `actif` est faux.
     */
    private mapper(data: any[]): Societe[] {
        return (data || [])
            .sort((a, b) => Number(a?.lft ?? 0) - Number(b?.lft ?? 0))
            .map(e => ({
                uid: e?.uid || '',
                raison: e?.raison_sociale || e?.libelle || '',
                code: e?.code_societe || '',
                actif: !e?.actif,
                enfants: e?.children?.length ? this.mapper(e.children) : [],
            }))
            .filter(s => s.uid);
    }

    // ── Sélection d'un compte ────────────────────────────────

    choisirCompte(compte: Compte): void {
        if (this.compteSelectionne?.uid === compte.uid) return;

        if (this.modifie) {
            Swal.fire({
                title: 'Modifications non enregistrées',
                text: 'Changer de compte abandonnera les cases que vous venez de cocher.',
                icon: 'warning',
                showCancelButton: true,
                confirmButtonText: 'Changer quand même',
                cancelButtonText: 'Rester',
                confirmButtonColor: '#00366e',
                cancelButtonColor: '#94A3B8',
                reverseButtons: true,
            }).then(r => {
                if (r.isConfirmed) this.ouvrirCompte(compte);
            });
            return;
        }
        this.ouvrirCompte(compte);
    }

    private ouvrirCompte(compte: Compte): void {
        this.compteSelectionne = compte;
        this.coches.clear();
        this.initial.clear();
        this.chargerAcces(compte);
    }

    /** Une lecture des accès, filtrée ou non sur un compte, sur une société. */
    private lireAcces(iduser: string, idsociete = ''): Promise<any> {
        return this.httService.getData(
            `${environment.api_url}auth/:save-acces-societe?idusers=${iduser}&idsociete=${idsociete}`,
            false, this.token
        ).toPromise()
            .then((res: any) => (res?.body?.status || res?.body?.success) ? res.body.data : null)
            .catch(() => null);
    }

    /**
     * Ce que chaque ligne d'accès désigne : la société, le compte, et l'uid de
     * la ligne.
     *
     * Les champs sont lus nommément. Une ligne embarque volontiers tout le
     * profil du compte, dont **sa propre société de rattachement** : la
     * chercher au jugé dans la ligne entière cocherait une société que
     * personne n'a accordée.
     */
    private analyserLignes(data: any): {ligne: string; societe: string; compte: string}[] {
        const rows: any[] = Array.isArray(data) ? data : (data ? [data] : []);
        if (!rows.length) return [];

        const connues = new Set(this.toutes().map(s => s.uid));
        if (!connues.size) return [];
        const comptes = new Set(this.comptes.map(c => c.uid));

        const versUid = (valeur: any, reference: Set<string>): string => {
            if (valeur == null) return '';
            const uid = (typeof valeur === 'object') ? valeur.uid : valeur;
            return typeof uid === 'string' && reference.has(uid) ? uid : '';
        };

        return rows.map(row => {
            const societe = versUid(row?.uid_societe, connues)
                || versUid(row?.datasociete, connues)
                || versUid(row?.idsociete, connues)
                || versUid(row?.societe, connues)
                || versUid(row?.societe_acces, connues);

            const compte = versUid(row?.idusers, comptes)
                || versUid(row?.datausers, comptes)
                || versUid(row?.users, comptes)
                || versUid(row?.user, comptes)
                || versUid(row?.user_acces, comptes);

            const cles = ['uid', 'uuid', 'uid_acces_societe', 'idacces_societe'];
            let ligne = '';
            for (const cle of cles) {
                const v = row?.[cle];
                if (typeof v === 'string' && v && !connues.has(v) && !comptes.has(v)) {
                    ligne = v;
                    break;
                }
            }
            if (!ligne && (typeof row?.id === 'string' || typeof row?.id === 'number')) {
                ligne = String(row.id);
            }

            return {ligne, societe, compte};
        });
    }

    /**
     * Les sociétés déjà accordées au compte, qui pré-cochent les cases.
     *
     * L'arbre est attendu d'abord : c'est lui qui dit ce qu'est une société.
     * Et si la lecture filtrée sur le seul compte ne rend rien, la question est
     * reposée société par société — le filtrage du point d'entrée n'est pas
     * documenté, et un écran à 0 ne doit pas être pris pour « aucun accès ».
     */
    private async chargerAcces(compte: Compte): Promise<void> {
        this.isloadingAcces = true;
        await this.arbrePret;
        if (this.compteSelectionne?.uid !== compte.uid) return;

        try {
            let lignes = this.analyserLignes(await this.lireAcces(compte.uid));

            if (!lignes.some(l => l.societe)) {
                const parSociete = await Promise.all(
                    this.toutes().map(soc => this.lireAcces(compte.uid, soc.uid)));
                lignes = parSociete.flatMap(data => this.analyserLignes(data));
            }

            if (this.compteSelectionne?.uid !== compte.uid) return;

            lignes.forEach(l => {
                if (!l.societe) return;
                this.coches.add(l.societe);
                this.initial.add(l.societe);
            });

            if (lignes.length && !this.coches.size) {
                this.erreur = `Le serveur a renvoyé ${lignes.length} accès pour ce compte, `
                    + `mais aucun ne désigne une société connue.`;
            }
        } catch {
            this.erreur = "Chargement des accès du compte impossible.";
        }

        this.isloadingAcces = false;
    }

    // ── Cases à cocher ───────────────────────────────────────
    // Chaque société se coche pour elle-même : donner accès à une maison mère
    // n'ouvre pas ses filiales, et l'inverse non plus. Un parent dont une
    // partie de la descendance est cochée le montre par un tiret.

    estCoche(s: Societe): boolean {
        return this.coches.has(s.uid);
    }

    basculer(s: Societe): void {
        this.coches.has(s.uid) ? this.coches.delete(s.uid) : this.coches.add(s.uid);
    }

    /** Coche ou décoche une société ET toute sa descendance, d'un seul geste. */
    basculerBranche(s: Societe, event: Event): void {
        event.stopPropagation();
        const branche = [s, ...this.descendants(s)];
        const cible = !branche.every(d => this.coches.has(d.uid));
        branche.forEach(d => cible ? this.coches.add(d.uid) : this.coches.delete(d.uid));
    }

    /** Un parent dont une partie seulement de la descendance est cochée. */
    estPartiel(s: Societe): boolean {
        if (!s.enfants.length) return false;
        const tous = this.descendants(s);
        const nb = tous.filter(d => this.coches.has(d.uid)).length;
        return nb > 0 && (nb < tous.length || !this.coches.has(s.uid));
    }

    private descendants(s: Societe): Societe[] {
        const out: Societe[] = [];
        const parcourir = (liste: Societe[]) => liste.forEach(e => {
            out.push(e);
            if (e.enfants.length) parcourir(e.enfants);
        });
        parcourir(s.enfants);
        return out;
    }

    /** L'arbre à plat, racines comprises. */
    private toutes(): Societe[] {
        const out: Societe[] = [];
        const parcourir = (liste: Societe[]) => liste.forEach(e => {
            out.push(e);
            if (e.enfants.length) parcourir(e.enfants);
        });
        parcourir(this.arbre);
        return out;
    }

    toutCocher(): void {
        this.toutes().forEach(s => this.coches.add(s.uid));
    }

    toutDecocher(): void {
        this.coches.clear();
    }

    get toutesCochees(): boolean {
        const plat = this.toutes();
        return plat.length > 0 && plat.every(s => this.coches.has(s.uid));
    }

    get partiellementCochees(): boolean {
        return this.coches.size > 0 && !this.toutesCochees;
    }

    basculerToutes(): void {
        this.toutesCochees ? this.toutDecocher() : this.toutCocher();
    }

    get nbCoches(): number {
        return this.coches.size;
    }

    get nbSocietes(): number {
        return this.toutes().length;
    }

    /** Y a-t-il quelque chose à enregistrer ? */
    get modifie(): boolean {
        if (!this.compteSelectionne) return false;
        if (this.coches.size !== this.initial.size) return true;
        for (const uid of this.coches) {
            if (!this.initial.has(uid)) return true;
        }
        return false;
    }

    // ── Repli des branches ───────────────────────────────────

    estReplie(s: Societe): boolean {
        return this.replies.has(s.uid);
    }

    basculerRepli(s: Societe, event: Event): void {
        event.stopPropagation();
        this.replies.has(s.uid) ? this.replies.delete(s.uid) : this.replies.add(s.uid);
    }

    // ── Recherche ────────────────────────────────────────────

    get comptesFiltres(): Compte[] {
        const q = this.rechercheCompte.trim().toLowerCase();
        if (!q) return this.comptes;
        return this.comptes.filter(c =>
            `${c.nom} ${c.email} ${c.role} ${c.service}`.toLowerCase().includes(q));
    }

    /** Filtre l'arbre en gardant les parents des correspondances. */
    get arbreFiltre(): Societe[] {
        const q = this.rechercheSociete.trim().toLowerCase();
        if (!q) return this.arbre;

        const filtrer = (noeuds: Societe[]): Societe[] => {
            const out: Societe[] = [];
            noeuds.forEach(n => {
                const enfants = filtrer(n.enfants);
                const correspond = `${n.raison} ${n.code}`.toLowerCase().includes(q);
                if (correspond || enfants.length) {
                    out.push({...n, enfants: enfants.length ? enfants : n.enfants});
                }
            });
            return out;
        };
        return filtrer(this.arbre);
    }

    initiales(nom: string): string {
        const mots = (nom || '').trim().split(/\s+/).filter(Boolean);
        if (!mots.length) return '?';
        return (mots[0][0] + (mots[1]?.[0] || '')).toUpperCase();
    }

    // ── Onglet « déjà attribuées » ─────────────────────────

    ouvrirVue(vue: 'comptes' | 'attribues'): void {
        this.vue = vue;
        if (vue === 'attribues' && !this.attributionsChargees) this.chargerAttributions();
    }

    rafraichirAttributions(): void {
        this.attributionsChargees = false;
        this.chargerAttributions();
    }

    /** Toutes les sociétés accordées, compte par compte. */
    async chargerAttributions(): Promise<void> {
        if (this.isloadingAttributions) return;
        this.isloadingAttributions = true;
        await this.arbrePret;

        const parCompte = new Map<string, Map<string, string>>();
        const retenir = (compte: string, societe: string, ligne: string) => {
            if (!parCompte.has(compte)) parCompte.set(compte, new Map());
            parCompte.get(compte)!.set(societe, ligne);
        };

        try {
            // Sans filtre : le serveur peut rendre tout l'historique d'un coup.
            const toutes = this.analyserLignes(await this.lireAcces(''));
            toutes.forEach(l => {
                if (l.societe && l.compte) retenir(l.compte, l.societe, l.ligne);
            });

            // Sinon, compte par compte : le filtre par utilisateur, lui, marche.
            if (!parCompte.size) {
                for (const compte of this.comptes) {
                    let lignes = this.analyserLignes(await this.lireAcces(compte.uid));
                    if (!lignes.some(l => l.societe)) {
                        const parSociete = await Promise.all(
                            this.toutes().map(soc => this.lireAcces(compte.uid, soc.uid)));
                        lignes = parSociete.flatMap(data => this.analyserLignes(data));
                    }
                    lignes.forEach(l => {
                        if (l.societe) retenir(compte.uid, l.societe, l.ligne);
                    });
                }
            }
        } catch {
            this.erreur = 'Lecture des sociétés attribuées impossible.';
        }

        const societes = new Map(this.toutes().map(s => [s.uid, s]));
        this.attributions = this.comptes
            .map(compte => ({
                compte,
                societes: [...(parCompte.get(compte.uid) || new Map<string, string>())]
                    .map(([uid, ligne]) => ({societe: societes.get(uid)!, ligne}))
                    .filter(a => !!a.societe)
                    .sort((a, b) => a.societe.raison.localeCompare(b.societe.raison)),
            }))
            .filter(a => a.societes.length);

        this.filtrerAttributions();
        this.attributionsChargees = true;
        this.isloadingAttributions = false;
    }

    filtrerAttributions(): void {
        const q = this.rechercheAttribution.trim().toLowerCase();
        if (!q) {
            this.attributionsFiltrees = this.attributions;
            return;
        }
        this.attributionsFiltrees = this.attributions
            .map(a => {
                const compte = `${a.compte.nom} ${a.compte.email} ${a.compte.role}`.toLowerCase();
                if (compte.includes(q)) return a;
                const societes = a.societes.filter(s =>
                    `${s.societe.raison} ${s.societe.code}`.toLowerCase().includes(q));
                return societes.length ? {compte: a.compte, societes} : null;
            })
            .filter((a): a is Attribution => a !== null);
    }

    get nbAttributions(): number {
        return this.attributions.reduce((n, a) => n + a.societes.length, 0);
    }

    modifierDepuisListe(compte: Compte): void {
        this.vue = 'comptes';
        this.choisirCompte(compte);
    }

    estEnRetrait(compte: Compte, accordee: Accordee): boolean {
        return this.retraitEnCours === `${compte.uid}|${accordee.societe.uid}`;
    }

    /** Retirer un accès depuis la liste, sans repasser par les cases. */
    retirerAccordee(compte: Compte, accordee: Accordee): void {
        if (this.retraitEnCours) return;
        Swal.fire({
            title: 'Retirer cet accès ?',
            html: `« ${accordee.societe.raison} » ne sera plus accessible à `
                + `<b>${compte.nom || compte.email}</b>.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: 'Retirer',
            cancelButtonText: 'Annuler',
            confirmButtonColor: '#B91C1C',
            cancelButtonColor: '#94A3B8',
            reverseButtons: true,
        }).then(r => {
            if (r.isConfirmed) this.envoyerRetrait(compte, accordee);
        });
    }

    private async envoyerRetrait(compte: Compte, accordee: Accordee): Promise<void> {
        this.retraitEnCours = `${compte.uid}|${accordee.societe.uid}`;

        const payload = {
            action: 3,
            idsociete: accordee.societe.uid,
            idusers: compte.uid,
            statut_acces_societe: 0,
        };

        try {
            const res: any = await this.httService.postData(
                `${environment.api_url}auth/:save-acces-societe`, payload, this.token).toPromise();

            if (res?.body?.status || res?.body?.success) {
                Swal.fire({
                    toast: true, position: 'top-end', icon: 'success',
                    title: 'Accès retiré', showConfirmButton: false, timer: 2200,
                });
                if (this.compteSelectionne?.uid === compte.uid) {
                    this.coches.delete(accordee.societe.uid);
                    this.initial.delete(accordee.societe.uid);
                }
            } else {
                Swal.fire({
                    title: 'Retrait impossible',
                    text: res?.body?.message || 'Le serveur a refusé la suppression.',
                    icon: 'error', confirmButtonText: 'OK',
                });
            }
        } catch (err: any) {
            Swal.fire({
                title: 'Retrait impossible',
                text: err?.error?.err?.message || 'Erreur réseau.',
                icon: 'error', confirmButtonText: 'OK',
            });
        }

        this.retraitEnCours = '';
        this.rafraichirAttributions();
    }

    // ── Enregistrement ───────────────────────────────────────

    /**
     * Le point d'entrée ne traite qu'un couple (compte, société) à la fois :
     * on poste donc une requête par case changée — `action: 1` pour une société
     * nouvellement cochée, `action: 3` pour une société décochée.
     *
     * Les appels sont enchaînés et non lancés en parallèle : sur une dizaine de
     * sociétés, le gain de temps serait nul et une rafale simultanée rend les
     * erreurs du serveur impossibles à rattacher à une ligne.
     */
    async enregistrer(): Promise<void> {
        if (!this.compteSelectionne || this.isSaving || !this.modifie) return;

        const compte = this.compteSelectionne;
        const ajouts = [...this.coches].filter(uid => !this.initial.has(uid));
        const retraits = [...this.initial].filter(uid => !this.coches.has(uid));
        const plat = this.toutes();

        this.isSaving = true;
        let reussis = 0;
        const echecs: string[] = [];

        for (const uid of [...ajouts, ...retraits]) {
            const ajout = ajouts.includes(uid);
            const libelle = plat.find(s => s.uid === uid)?.raison || uid;
            try {
                const res: any = await this.httService.postData(
                    `${environment.api_url}auth/:save-acces-societe`,
                    {
                        action: ajout ? 1 : 3,
                        idsociete: uid,
                        idusers: compte.uid,
                        statut_acces_societe: ajout ? 1 : 0,
                    },
                    this.token
                ).toPromise();

                if (res?.body?.status || res?.body?.success) {
                    reussis++;
                } else {
                    echecs.push(`${libelle} : ${res?.body?.message || 'refusé par le serveur'}`);
                }
            } catch (err: any) {
                echecs.push(`${libelle} : ${err?.error?.err?.message || 'erreur réseau'}`);
            }
        }

        this.isSaving = false;

        if (!echecs.length) {
            Swal.fire({
                title: 'Accès enregistrés',
                html: `${this.coches.size} société(s) accordée(s) à « ${compte.nom || compte.email} ».`,
                icon: 'success',
                confirmButtonText: 'OK',
            });
        } else {
            Swal.fire({
                title: reussis ? 'Enregistrement partiel' : 'Enregistrement impossible',
                html: `${reussis} modification(s) appliquée(s).<br><br>`
                    + `<span style="color:#B91C1C">${echecs.join('<br>')}</span>`,
                icon: reussis ? 'warning' : 'error',
                confirmButtonText: 'OK',
            });
        }

        // On relit plutôt que de supposer : le serveur a le dernier mot.
        this.attributionsChargees = false;
        this.ouvrirCompte(compte);
    }

    annuler(): void {
        if (this.compteSelectionne) this.ouvrirCompte(this.compteSelectionne);
    }
}
