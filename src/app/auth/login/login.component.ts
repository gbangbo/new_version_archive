import {CommonModule} from '@angular/common';
import {Component, OnDestroy, OnInit} from '@angular/core';
import {FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators} from '@angular/forms';
import {ActivatedRoute, Router, RouterModule} from '@angular/router';
import {ToastrService} from 'ngx-toastr';
import {HttpService} from "../../core/http.service";
import {environment} from "../../../environments/environment";
import {cryptSession, decode64} from "../../config/config";
import {PARAM_RETOUR, cheminDeRetour, parametresRetour} from "../../protect/retour-url";

@Component({
    selector: 'app-login',
    imports: [CommonModule, RouterModule, FormsModule, ReactiveFormsModule],
    templateUrl: './login.component.html',
    styleUrl: './login.component.scss'
})

export class LoginComponent implements OnInit, OnDestroy {

    public show: boolean = false;
    public loginForm: FormGroup;
    public validate: boolean = false;
    loading: boolean = false;
    errorTexte: string = "";


    /**
     * Page demandée avant la connexion, posée par AdminGuard. Elle est lue ici
     * une fois pour toutes : la session est effacée juste après, mais le
     * paramètre d'URL, lui, reste.
     */
    private retour: string | null = null;

    constructor(public router: Router, private toast: ToastrService, private httService: HttpService,
                private route: ActivatedRoute) {
        this.retour = cheminDeRetour(this.route.snapshot.queryParamMap.get(PARAM_RETOUR));
        localStorage.removeItem('user');
        sessionStorage.removeItem('_temp_');
        sessionStorage.removeItem(environment.CONFIG.APP_TOKEN_NAME);
        // const userDetails = localStorage.getItem('user');
        // if (userDetails?.length != null) {
        //     router.navigate(['/accueil'])
        // }
        this.loginForm = new FormGroup({
            email: new FormControl("", [Validators.required, Validators.email]),
            password: new FormControl("", Validators.required)
        })
    }

    ngOnInit(): void {
        // document.body.setAttribute('style',
        //     "background-image: url('http://localhost:3011/assets/images/login/ged_cover.png') !important;" +
        //     "background-size: cover !important;" +
        //     "background-position: center center !important;" +
        //     "background-repeat: no-repeat !important;"
        // );
    }

    ngOnDestroy(): void {
        // document.body.removeAttribute('style');
    }


    showPassword() {
        this.show = !this.show;
    }

    login() {
        this.validate = true;
        this.errorTexte = "";
        if (this.loginForm.valid) {


            let user = {
                email: "Test@gmail.com",
                password: "test123"
            };

            this.loading = true;
            this.httService.postData(`${environment.api_url}auth/:login`, {
                "email": this.loginForm.value.email,
                "password": this.loginForm.value.password
            }, '')
                .toPromise()
                .then(async (res: any) => {


                    if (res.body.status) {

                        let response: any = {...res.body.data, ...res.body.data.datas_users};
                        delete response.datas_users;

                        if (parseInt(response?.datasociete?.double_auth || 0)) {
                            const mapDataTemp = {
                                ...response,
                                err: this.loginForm.value.password,
                                _menu: [],
                                dataUsers: []
                            };

                            const mapSessionTemp = cryptSession(JSON.stringify(mapDataTemp), decode64(environment.CONFIG.APP_PASS));
                            sessionStorage.setItem(`_temp_`, mapSessionTemp);
                            // La destination passe l'étape OTP avec l'utilisateur.
                            this.router.navigate(["/auth/confirme-auth-otp"], parametresRetour(this.retour));
                            return;
                        }


                        try {
                            const res: any = await this.httService.getData(`${environment.api_url}auth/:rolemenu?idrole=${response?.dataroles?.uid}&idsociete=${response?.datasociete?.uid}`,
                                false, response?.access_token).toPromise();
                            if (res?.body?.success && res?.body?.data?.datamenu?.length) {
                                const trierParRang = (noeuds: any[]): any[] =>
                                    [...(noeuds || [])]
                                        .sort((a: any, b: any) => (a?.rang ?? 0) - (b?.rang ?? 0))
                                        .map((n: any) => ({...n, children: trierParRang(n?.children)}));

                                response._menu = trierParRang(res.body.data.datamenu);
                            }
                        } catch {

                        }

                        /* Sans menu, l'utilisateur arriverait sur une application
                           vide : chaque route est contrôlée contre users._menu et
                           renverrait /error405. On arrête la connexion ici plutôt
                           que de le laisser entrer nulle part. */
                        if (!response?._menu?.length) {
                            this.loading = false;
                            const role = response?.dataroles?.libelle_role
                                || response?.dataroles?.libelle_roles
                                || response?.dataroles?.name_roles
                                || '';
                            const message = role
                                ? `Aucun menu n'est associé au rôle « ${role} ». Contactez l'administrateur pour qu'un accès vous soit attribué.`
                                : "Aucun menu n'est associé à votre rôle. Contactez l'administrateur pour qu'un accès vous soit attribué.";
                            this.errorTexte = message;
                            this.toast.error(message, '', {
                                positionClass: 'toast-top-right',
                                closeButton: true,
                                timeOut: 6000
                            });
                            // Aucune session n'est ouverte : la connexion s'arrête là
                            sessionStorage.removeItem(environment.CONFIG.APP_TOKEN_NAME);
                            return;
                        }

                        const mapData = {
                            ...response
                        };

                        const mapSession = cryptSession(JSON.stringify(mapData), decode64(environment.CONFIG.APP_PASS));
                        sessionStorage.setItem(environment.CONFIG.APP_TOKEN_NAME, mapSession);
                        localStorage.setItem("user", JSON.stringify(user));
                        console.log('mapData',mapData)
                        if (!localStorage.getItem(environment.CONFIG.layout_name)) {
                            localStorage.setItem(environment.CONFIG.layout_name, 'dark-sidebar');
                        }
                        // Lien profond suivi jusqu'au bout : on reprend le
                        // parcours là où il avait été interrompu.
                        this.router.navigateByUrl(this.retour || "/accueil");
                    } else {
                        this.loading = false;
                        this.toast.error(`${res?.body?.message || 'Une erreur est survenue.'} `, '',
                            {
                                positionClass: 'toast-top-right',
                                closeButton: true,
                                timeOut: 3000
                            })
                        setTimeout(() => {
                            this.errorTexte = res?.body?.message || 'Une erreur est survenue.';
                        }, 3000)
                    }


                })
                .catch((err) => {
                    this.loading = false;
                    console.log("err ====", err)
                    this.errorTexte = `${err?.error?.err?.message || 'Une erreur est survenue.'} `;
                    // this.toast.error(`${err?.error?.err?.message || 'Une erreur est survenue.'} `, '',
                    //     {
                    //         positionClass: 'toast-top-right',
                    //         closeButton: true,
                    //         timeOut: 3000
                    //     })
                    // setTimeout(() => {
                    //     this.errorTexte = `${err?.error?.err?.message || 'Une erreur est survenue.'} `;
                    // }, 3000)
                });
        }
    }

}
