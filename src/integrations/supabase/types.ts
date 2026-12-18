export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.17"
  }
  public: {
    Tables: {
      alerta: {
        Row: {
          apuracao_id: string | null
          compra_id: string | null
          created_at: string
          entidade_id: string
          id: string
          leva_id: string | null
          mensagem: string
          regra: string
          severidade: Database["public"]["Enums"]["severidade"]
          tratado_em: string | null
          tratado_por: string | null
          tratativa: string | null
          valores: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          apuracao_id?: string | null
          compra_id?: string | null
          created_at?: string
          entidade_id: string
          id?: string
          leva_id?: string | null
          mensagem: string
          regra: string
          severidade: Database["public"]["Enums"]["severidade"]
          tratado_em?: string | null
          tratado_por?: string | null
          tratativa?: string | null
          valores?: NonNullable<Json>
        }
        Update: {
          apuracao_id?: string | null
          compra_id?: string | null
          created_at?: string
          entidade_id?: string
          id?: string
          leva_id?: string | null
          mensagem?: string
          regra?: string
          severidade?: Database["public"]["Enums"]["severidade"]
          tratado_em?: string | null
          tratado_por?: string | null
          tratativa?: string | null
          valores?: NonNullable<Json>
        }
        Relationships: [
          {
            foreignKeyName: "alerta_apuracao_id_fkey"
            columns: ["apuracao_id"]
            isOneToOne: false
            referencedRelation: "apuracao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerta_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerta_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_ciclo_caixa"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "alerta_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerta_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_dossie"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "alerta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "alerta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "alerta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "alerta_leva_id_fkey"
            columns: ["leva_id"]
            isOneToOne: false
            referencedRelation: "leva"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "alerta_leva_id_fkey"
            columns: ["leva_id"]
            isOneToOne: false
            referencedRelation: "vw_margem_leva"
            referencedColumns: ["leva_id"]
          },
          {
            foreignKeyName: "alerta_tratado_por_fkey"
            columns: ["tratado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      apuracao: {
        Row: {
          compra_id: string
          created_at: string
          id: string
          importacao_id: string
          peso_fino: number
          teor_apurado: number
          updated_at: string
          venda_id: string | null
        }
        ComputedFields: never
        Insert: {
          compra_id: string
          created_at?: string
          id?: string
          importacao_id: string
          peso_fino: number
          teor_apurado: number
          updated_at?: string
          venda_id?: string | null
        }
        Update: {
          compra_id?: string
          created_at?: string
          id?: string
          importacao_id?: string
          peso_fino?: number
          teor_apurado?: number
          updated_at?: string
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "apuracao_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: true
            referencedRelation: "compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "apuracao_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: true
            referencedRelation: "vw_ciclo_caixa"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "apuracao_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: true
            referencedRelation: "vw_compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "apuracao_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: true
            referencedRelation: "vw_dossie"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "apuracao_importacao_id_fkey"
            columns: ["importacao_id"]
            isOneToOne: false
            referencedRelation: "importacao_apuracao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "apuracao_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["id"]
          },
        ]
      }
      apuracao_historico: {
        Row: {
          apuracao_id: string
          id: string
          importacao_id: string | null
          peso_fino_anterior: number
          peso_fino_novo: number
          registrado_em: string
          teor_anterior: number
          teor_novo: number
        }
        ComputedFields: never
        Insert: {
          apuracao_id: string
          id?: string
          importacao_id?: string | null
          peso_fino_anterior: number
          peso_fino_novo: number
          registrado_em?: string
          teor_anterior: number
          teor_novo: number
        }
        Update: {
          apuracao_id?: string
          id?: string
          importacao_id?: string | null
          peso_fino_anterior?: number
          peso_fino_novo?: number
          registrado_em?: string
          teor_anterior?: number
          teor_novo?: number
        }
        Relationships: [
          {
            foreignKeyName: "apuracao_historico_apuracao_id_fkey"
            columns: ["apuracao_id"]
            isOneToOne: false
            referencedRelation: "apuracao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "apuracao_historico_importacao_id_fkey"
            columns: ["importacao_id"]
            isOneToOne: false
            referencedRelation: "importacao_apuracao"
            referencedColumns: ["id"]
          },
        ]
      }
      atendimento: {
        Row: {
          created_at: string
          descarte_motivo: string | null
          entidade_id: string
          id: string
          lancado_em: string | null
          lancado_por: string | null
          origem_mensagem_id: string | null
          origem_telefone: string | null
          recebido_em: string
          situacao: Database["public"]["Enums"]["situacao_atendimento"]
          texto: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          descarte_motivo?: string | null
          entidade_id: string
          id?: string
          lancado_em?: string | null
          lancado_por?: string | null
          origem_mensagem_id?: string | null
          origem_telefone?: string | null
          recebido_em: string
          situacao?: Database["public"]["Enums"]["situacao_atendimento"]
          texto?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          descarte_motivo?: string | null
          entidade_id?: string
          id?: string
          lancado_em?: string | null
          lancado_por?: string | null
          origem_mensagem_id?: string | null
          origem_telefone?: string | null
          recebido_em?: string
          situacao?: Database["public"]["Enums"]["situacao_atendimento"]
          texto?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "atendimento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "atendimento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "atendimento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "atendimento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "atendimento_lancado_por_fkey"
            columns: ["lancado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      atendimento_midia: {
        Row: {
          atendimento_id: string
          bytes: number | null
          created_at: string
          id: string
          mime_type: string | null
          recebido_em: string
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          atendimento_id: string
          bytes?: number | null
          created_at?: string
          id?: string
          mime_type?: string | null
          recebido_em?: string
          storage_path: string
        }
        Update: {
          atendimento_id?: string
          bytes?: number | null
          created_at?: string
          id?: string
          mime_type?: string | null
          recebido_em?: string
          storage_path?: string
        }
        Relationships: [
          {
            foreignKeyName: "atendimento_midia_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "atendimento"
            referencedColumns: ["id"]
          },
        ]
      }
      baixa: {
        Row: {
          conta_id: string
          created_at: string
          criado_por: string | null
          data: string
          desconto: number
          id: string
          juros: number
          lancamento_id: string
          observacao: string | null
          valor: number
        }
        ComputedFields: never
        Insert: {
          conta_id: string
          created_at?: string
          criado_por?: string | null
          data: string
          desconto?: number
          id?: string
          juros?: number
          lancamento_id: string
          observacao?: string | null
          valor: number
        }
        Update: {
          conta_id?: string
          created_at?: string
          criado_por?: string | null
          data?: string
          desconto?: number
          id?: string
          juros?: number
          lancamento_id?: string
          observacao?: string | null
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "baixa_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baixa_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "baixa_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "baixa_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "baixa_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baixa_lancamento_id_fkey"
            columns: ["lancamento_id"]
            isOneToOne: false
            referencedRelation: "lancamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baixa_lancamento_id_fkey"
            columns: ["lancamento_id"]
            isOneToOne: false
            referencedRelation: "vw_lancamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baixa_lancamento_id_fkey"
            columns: ["lancamento_id"]
            isOneToOne: false
            referencedRelation: "vw_venda_balcao"
            referencedColumns: ["lancamento_id"]
          },
        ]
      }
      categoria: {
        Row: {
          ativa: boolean
          codigo: string
          created_at: string
          escopo: string
          id: string
          natureza: Database["public"]["Enums"]["natureza_lancamento"]
          nome: string
          operacional: boolean
          pai_id: string | null
        }
        ComputedFields: never
        Insert: {
          ativa?: boolean
          codigo: string
          created_at?: string
          escopo?: string
          id?: string
          natureza: Database["public"]["Enums"]["natureza_lancamento"]
          nome: string
          operacional?: boolean
          pai_id?: string | null
        }
        Update: {
          ativa?: boolean
          codigo?: string
          created_at?: string
          escopo?: string
          id?: string
          natureza?: Database["public"]["Enums"]["natureza_lancamento"]
          nome?: string
          operacional?: boolean
          pai_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "categoria_pai_id_fkey"
            columns: ["pai_id"]
            isOneToOne: false
            referencedRelation: "categoria"
            referencedColumns: ["id"]
          },
        ]
      }
      categoria_regra: {
        Row: {
          ativa: boolean
          categoria_id: string
          created_at: string
          criado_por: string | null
          entidade_id: string | null
          id: string
          padrao: string
          prioridade: number
        }
        ComputedFields: never
        Insert: {
          ativa?: boolean
          categoria_id: string
          created_at?: string
          criado_por?: string | null
          entidade_id?: string | null
          id?: string
          padrao: string
          prioridade?: number
        }
        Update: {
          ativa?: boolean
          categoria_id?: string
          created_at?: string
          criado_por?: string | null
          entidade_id?: string | null
          id?: string
          padrao?: string
          prioridade?: number
        }
        Relationships: [
          {
            foreignKeyName: "categoria_regra_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categoria"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "categoria_regra_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "categoria_regra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "categoria_regra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "categoria_regra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "categoria_regra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      centro_custo: {
        Row: {
          ativo: boolean
          codigo: string
          created_at: string
          entidade_id: string | null
          id: string
          nome: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          codigo: string
          created_at?: string
          entidade_id?: string | null
          id?: string
          nome: string
        }
        Update: {
          ativo?: boolean
          codigo?: string
          created_at?: string
          entidade_id?: string | null
          id?: string
          nome?: string
        }
        Relationships: [
          {
            foreignKeyName: "centro_custo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "centro_custo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "centro_custo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "centro_custo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      cliente: {
        Row: {
          ativo: boolean
          bairro: string | null
          celular: string | null
          cep: string | null
          cidade: string | null
          codigo: string
          complemento: string | null
          compra_ouro: boolean
          contribuinte: string | null
          cor: string | null
          created_at: string
          data_nascimento: string | null
          documento: string | null
          email: string | null
          email_nfe: string | null
          fone: string | null
          id: string
          inscricao_estadual: string | null
          logradouro: string | null
          nome: string
          nome_busca: string | null
          nome_fantasia: string | null
          numero: string | null
          observacao: string | null
          rg: string | null
          tipo_pessoa: Database["public"]["Enums"]["tipo_pessoa"]
          uf: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          bairro?: string | null
          celular?: string | null
          cep?: string | null
          cidade?: string | null
          codigo: string
          complemento?: string | null
          compra_ouro?: boolean
          contribuinte?: string | null
          cor?: string | null
          created_at?: string
          data_nascimento?: string | null
          documento?: string | null
          email?: string | null
          email_nfe?: string | null
          fone?: string | null
          id?: string
          inscricao_estadual?: string | null
          logradouro?: string | null
          nome: string
          nome_busca?: never
          nome_fantasia?: string | null
          numero?: string | null
          observacao?: string | null
          rg?: string | null
          tipo_pessoa?: Database["public"]["Enums"]["tipo_pessoa"]
          uf?: string | null
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          bairro?: string | null
          celular?: string | null
          cep?: string | null
          cidade?: string | null
          codigo?: string
          complemento?: string | null
          compra_ouro?: boolean
          contribuinte?: string | null
          cor?: string | null
          created_at?: string
          data_nascimento?: string | null
          documento?: string | null
          email?: string | null
          email_nfe?: string | null
          fone?: string | null
          id?: string
          inscricao_estadual?: string | null
          logradouro?: string | null
          nome?: string
          nome_busca?: never
          nome_fantasia?: string | null
          numero?: string | null
          observacao?: string | null
          rg?: string | null
          tipo_pessoa?: Database["public"]["Enums"]["tipo_pessoa"]
          uf?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      cliente_contato: {
        Row: {
          cliente_id: string
          created_at: string
          email: string | null
          id: string
          nome: string
          observacao: string | null
          telefone: string | null
          tipo: string | null
        }
        ComputedFields: never
        Insert: {
          cliente_id: string
          created_at?: string
          email?: string | null
          id?: string
          nome: string
          observacao?: string | null
          telefone?: string | null
          tipo?: string | null
        }
        Update: {
          cliente_id?: string
          created_at?: string
          email?: string | null
          id?: string
          nome?: string
          observacao?: string | null
          telefone?: string | null
          tipo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cliente_contato_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
        ]
      }
      compra: {
        Row: {
          atendimento_id: string | null
          cancelada_motivo: string | null
          cliente_id: string | null
          competencia: string | null
          comprador_id: string | null
          comprador_nome: string | null
          created_at: string
          criado_por: string | null
          data: string
          descricao_joias: string | null
          entidade_id: string
          enviado: boolean
          forma_pagamento: Database["public"]["Enums"]["forma_pagamento"]
          id: string
          lote_id: string | null
          nf_entrada: string | null
          nf_entrada_chave: string | null
          override_motivo: string | null
          peso_bruto_g: number | null
          pessoa_id: string | null
          situacao: Database["public"]["Enums"]["situacao_compra"]
          updated_at: string
          valor_pago: number
        }
        ComputedFields: never
        Insert: {
          atendimento_id?: string | null
          cancelada_motivo?: string | null
          cliente_id?: string | null
          competencia?: never
          comprador_id?: string | null
          comprador_nome?: string | null
          created_at?: string
          criado_por?: string | null
          data: string
          descricao_joias?: string | null
          entidade_id: string
          enviado?: boolean
          forma_pagamento: Database["public"]["Enums"]["forma_pagamento"]
          id?: string
          lote_id?: string | null
          nf_entrada?: string | null
          nf_entrada_chave?: string | null
          override_motivo?: string | null
          peso_bruto_g?: number | null
          pessoa_id?: string | null
          situacao?: Database["public"]["Enums"]["situacao_compra"]
          updated_at?: string
          valor_pago: number
        }
        Update: {
          atendimento_id?: string | null
          cancelada_motivo?: string | null
          cliente_id?: string | null
          competencia?: never
          comprador_id?: string | null
          comprador_nome?: string | null
          created_at?: string
          criado_por?: string | null
          data?: string
          descricao_joias?: string | null
          entidade_id?: string
          enviado?: boolean
          forma_pagamento?: Database["public"]["Enums"]["forma_pagamento"]
          id?: string
          lote_id?: string | null
          nf_entrada?: string | null
          nf_entrada_chave?: string | null
          override_motivo?: string | null
          peso_bruto_g?: number | null
          pessoa_id?: string | null
          situacao?: Database["public"]["Enums"]["situacao_compra"]
          updated_at?: string
          valor_pago?: number
        }
        Relationships: [
          {
            foreignKeyName: "compra_atendimento_id_fkey"
            columns: ["atendimento_id"]
            isOneToOne: false
            referencedRelation: "atendimento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_comprador_id_fkey"
            columns: ["comprador_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "compra_lote_fk"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "lote"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoa"
            referencedColumns: ["id"]
          },
        ]
      }
      compra_item: {
        Row: {
          compra_id: string
          created_at: string
          gramas_brutas: number
          gramas_finas_declaradas: number | null
          id: string
          pureza_declarada: number
          teor_id: number
        }
        ComputedFields: never
        Insert: {
          compra_id: string
          created_at?: string
          gramas_brutas: number
          gramas_finas_declaradas?: never
          id?: string
          pureza_declarada: number
          teor_id: number
        }
        Update: {
          compra_id?: string
          created_at?: string
          gramas_brutas?: number
          gramas_finas_declaradas?: never
          id?: string
          pureza_declarada?: number
          teor_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "compra_item_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_item_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_ciclo_caixa"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "compra_item_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_item_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_dossie"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "compra_item_teor_id_fkey"
            columns: ["teor_id"]
            isOneToOne: false
            referencedRelation: "teor"
            referencedColumns: ["id"]
          },
        ]
      }
      conciliacao: {
        Row: {
          automatica: boolean
          baixa_id: string
          conciliado_por: string | null
          created_at: string
          extrato_item_id: string
          id: string
        }
        ComputedFields: never
        Insert: {
          automatica?: boolean
          baixa_id: string
          conciliado_por?: string | null
          created_at?: string
          extrato_item_id: string
          id?: string
        }
        Update: {
          automatica?: boolean
          baixa_id?: string
          conciliado_por?: string | null
          created_at?: string
          extrato_item_id?: string
          id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conciliacao_baixa_id_fkey"
            columns: ["baixa_id"]
            isOneToOne: false
            referencedRelation: "baixa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conciliacao_baixa_id_fkey"
            columns: ["baixa_id"]
            isOneToOne: false
            referencedRelation: "vw_baixa_pendente"
            referencedColumns: ["baixa_id"]
          },
          {
            foreignKeyName: "conciliacao_conciliado_por_fkey"
            columns: ["conciliado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conciliacao_extrato_item_id_fkey"
            columns: ["extrato_item_id"]
            isOneToOne: false
            referencedRelation: "extrato_item"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conciliacao_extrato_item_id_fkey"
            columns: ["extrato_item_id"]
            isOneToOne: false
            referencedRelation: "vw_extrato_pendente"
            referencedColumns: ["extrato_item_id"]
          },
        ]
      }
      conta: {
        Row: {
          agencia: string | null
          ativa: boolean
          banco: string | null
          created_at: string
          data_inicial: string
          entidade_id: string
          id: string
          nome: string
          numero: string | null
          paga_compras: boolean
          saldo_inicial: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          agencia?: string | null
          ativa?: boolean
          banco?: string | null
          created_at?: string
          data_inicial: string
          entidade_id: string
          id?: string
          nome: string
          numero?: string | null
          paga_compras?: boolean
          saldo_inicial?: number
          updated_at?: string
        }
        Update: {
          agencia?: string | null
          ativa?: boolean
          banco?: string | null
          created_at?: string
          data_inicial?: string
          entidade_id?: string
          id?: string
          nome?: string
          numero?: string | null
          paga_compras?: boolean
          saldo_inicial?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      contraparte: {
        Row: {
          apelidos: string[]
          ativa: boolean
          cnpj: string | null
          created_at: string
          id: string
          nome: string
        }
        ComputedFields: never
        Insert: {
          apelidos?: string[]
          ativa?: boolean
          cnpj?: string | null
          created_at?: string
          id?: string
          nome: string
        }
        Update: {
          apelidos?: string[]
          ativa?: boolean
          cnpj?: string | null
          created_at?: string
          id?: string
          nome?: string
        }
        Relationships: []
      }
      cotacao: {
        Row: {
          created_at: string
          data: string
          fonte: string | null
          id: string
          metal: Database["public"]["Enums"]["metal"]
          valor_grama_fina: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data: string
          fonte?: string | null
          id?: string
          metal: Database["public"]["Enums"]["metal"]
          valor_grama_fina: number
        }
        Update: {
          created_at?: string
          data?: string
          fonte?: string | null
          id?: string
          metal?: Database["public"]["Enums"]["metal"]
          valor_grama_fina?: number
        }
        Relationships: []
      }
      demanda: {
        Row: {
          competencia: string | null
          concluida_em: string | null
          created_at: string
          criado_por: string | null
          descricao: string | null
          entidade_id: string | null
          id: string
          modelo_id: string | null
          prazo: string | null
          prioridade: Database["public"]["Enums"]["prioridade_demanda"]
          responsavel_id: string | null
          situacao: Database["public"]["Enums"]["situacao_demanda"]
          titulo: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          competencia?: string | null
          concluida_em?: string | null
          created_at?: string
          criado_por?: string | null
          descricao?: string | null
          entidade_id?: string | null
          id?: string
          modelo_id?: string | null
          prazo?: string | null
          prioridade?: Database["public"]["Enums"]["prioridade_demanda"]
          responsavel_id?: string | null
          situacao?: Database["public"]["Enums"]["situacao_demanda"]
          titulo: string
          updated_at?: string
        }
        Update: {
          competencia?: string | null
          concluida_em?: string | null
          created_at?: string
          criado_por?: string | null
          descricao?: string | null
          entidade_id?: string | null
          id?: string
          modelo_id?: string | null
          prazo?: string | null
          prioridade?: Database["public"]["Enums"]["prioridade_demanda"]
          responsavel_id?: string | null
          situacao?: Database["public"]["Enums"]["situacao_demanda"]
          titulo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "demanda_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demanda_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demanda_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "demanda_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "demanda_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "demanda_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "demanda_modelo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demanda_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      demanda_anexo: {
        Row: {
          caminho: string
          created_at: string
          demanda_id: string
          enviado_por: string | null
          id: string
          nome: string
          tamanho: number | null
          tipo_mime: string | null
        }
        ComputedFields: never
        Insert: {
          caminho: string
          created_at?: string
          demanda_id: string
          enviado_por?: string | null
          id?: string
          nome: string
          tamanho?: number | null
          tipo_mime?: string | null
        }
        Update: {
          caminho?: string
          created_at?: string
          demanda_id?: string
          enviado_por?: string | null
          id?: string
          nome?: string
          tamanho?: number | null
          tipo_mime?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "demanda_anexo_demanda_id_fkey"
            columns: ["demanda_id"]
            isOneToOne: false
            referencedRelation: "demanda"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demanda_anexo_enviado_por_fkey"
            columns: ["enviado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      demanda_evento: {
        Row: {
          autor_id: string | null
          created_at: string
          de: string | null
          demanda_id: string
          id: string
          para: string | null
          texto: string | null
          tipo: Database["public"]["Enums"]["tipo_evento_demanda"]
        }
        ComputedFields: never
        Insert: {
          autor_id?: string | null
          created_at?: string
          de?: string | null
          demanda_id: string
          id?: string
          para?: string | null
          texto?: string | null
          tipo: Database["public"]["Enums"]["tipo_evento_demanda"]
        }
        Update: {
          autor_id?: string | null
          created_at?: string
          de?: string | null
          demanda_id?: string
          id?: string
          para?: string | null
          texto?: string | null
          tipo?: Database["public"]["Enums"]["tipo_evento_demanda"]
        }
        Relationships: [
          {
            foreignKeyName: "demanda_evento_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demanda_evento_demanda_id_fkey"
            columns: ["demanda_id"]
            isOneToOne: false
            referencedRelation: "demanda"
            referencedColumns: ["id"]
          },
        ]
      }
      demanda_modelo: {
        Row: {
          ativo: boolean
          created_at: string
          criado_por: string | null
          descricao: string | null
          dia: number
          dia_util: boolean
          entidade_id: string | null
          id: string
          prioridade: Database["public"]["Enums"]["prioridade_demanda"]
          responsavel_id: string | null
          titulo: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          created_at?: string
          criado_por?: string | null
          descricao?: string | null
          dia: number
          dia_util?: boolean
          entidade_id?: string | null
          id?: string
          prioridade?: Database["public"]["Enums"]["prioridade_demanda"]
          responsavel_id?: string | null
          titulo: string
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          criado_por?: string | null
          descricao?: string | null
          dia?: number
          dia_util?: boolean
          entidade_id?: string | null
          id?: string
          prioridade?: Database["public"]["Enums"]["prioridade_demanda"]
          responsavel_id?: string | null
          titulo?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "demanda_modelo_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demanda_modelo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "demanda_modelo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "demanda_modelo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "demanda_modelo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "demanda_modelo_responsavel_id_fkey"
            columns: ["responsavel_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      documento: {
        Row: {
          bytes: number | null
          compra_id: string
          created_at: string
          enviado_por: string | null
          id: string
          mime_type: string | null
          nome: string | null
          origem_midia_id: string | null
          storage_path: string
          tipo: Database["public"]["Enums"]["tipo_documento"]
        }
        ComputedFields: never
        Insert: {
          bytes?: number | null
          compra_id: string
          created_at?: string
          enviado_por?: string | null
          id?: string
          mime_type?: string | null
          nome?: string | null
          origem_midia_id?: string | null
          storage_path: string
          tipo: Database["public"]["Enums"]["tipo_documento"]
        }
        Update: {
          bytes?: number | null
          compra_id?: string
          created_at?: string
          enviado_por?: string | null
          id?: string
          mime_type?: string | null
          nome?: string | null
          origem_midia_id?: string | null
          storage_path?: string
          tipo?: Database["public"]["Enums"]["tipo_documento"]
        }
        Relationships: [
          {
            foreignKeyName: "documento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_ciclo_caixa"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "documento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_dossie"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "documento_enviado_por_fkey"
            columns: ["enviado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "documento_origem_midia_id_fkey"
            columns: ["origem_midia_id"]
            isOneToOne: false
            referencedRelation: "atendimento_midia"
            referencedColumns: ["id"]
          },
        ]
      }
      entidade: {
        Row: {
          ativa: boolean
          bairro: string | null
          cep: string | null
          cidade: string | null
          cnae: string | null
          complemento: string | null
          created_at: string
          dados_receita: Json | null
          documento: string | null
          email: string | null
          id: string
          inscricoes_estaduais: string[]
          logradouro: string | null
          natureza_juridica: string | null
          nome: string
          numero: string | null
          observacao: string | null
          razao_social: string | null
          regime: string | null
          socio_majoritario_id: string | null
          telefone: string | null
          tipo: Database["public"]["Enums"]["tipo_entidade"]
          uf: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ativa?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnae?: string | null
          complemento?: string | null
          created_at?: string
          dados_receita?: Json | null
          documento?: string | null
          email?: string | null
          id?: string
          inscricoes_estaduais?: string[]
          logradouro?: string | null
          natureza_juridica?: string | null
          nome: string
          numero?: string | null
          observacao?: string | null
          razao_social?: string | null
          regime?: string | null
          socio_majoritario_id?: string | null
          telefone?: string | null
          tipo: Database["public"]["Enums"]["tipo_entidade"]
          uf?: string | null
          updated_at?: string
        }
        Update: {
          ativa?: boolean
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          cnae?: string | null
          complemento?: string | null
          created_at?: string
          dados_receita?: Json | null
          documento?: string | null
          email?: string | null
          id?: string
          inscricoes_estaduais?: string[]
          logradouro?: string | null
          natureza_juridica?: string | null
          nome?: string
          numero?: string | null
          observacao?: string | null
          razao_social?: string | null
          regime?: string | null
          socio_majoritario_id?: string | null
          telefone?: string | null
          tipo?: Database["public"]["Enums"]["tipo_entidade"]
          uf?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "entidade_socio_majoritario_id_fkey"
            columns: ["socio_majoritario_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entidade_socio_majoritario_id_fkey"
            columns: ["socio_majoritario_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "entidade_socio_majoritario_id_fkey"
            columns: ["socio_majoritario_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "entidade_socio_majoritario_id_fkey"
            columns: ["socio_majoritario_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      extrato_item: {
        Row: {
          conta_id: string
          created_at: string
          data: string
          descricao: string | null
          fitid: string
          id: string
          ignorado: boolean
          ignorado_motivo: string | null
          importacao_id: string
          memo: string | null
          valor: number
        }
        ComputedFields: never
        Insert: {
          conta_id: string
          created_at?: string
          data: string
          descricao?: string | null
          fitid: string
          id?: string
          ignorado?: boolean
          ignorado_motivo?: string | null
          importacao_id: string
          memo?: string | null
          valor: number
        }
        Update: {
          conta_id?: string
          created_at?: string
          data?: string
          descricao?: string | null
          fitid?: string
          id?: string
          ignorado?: boolean
          ignorado_motivo?: string | null
          importacao_id?: string
          memo?: string | null
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "extrato_item_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "extrato_item_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "extrato_item_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "extrato_item_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "extrato_item_importacao_id_fkey"
            columns: ["importacao_id"]
            isOneToOne: false
            referencedRelation: "importacao_extrato"
            referencedColumns: ["id"]
          },
        ]
      }
      fornecedor: {
        Row: {
          ativo: boolean
          bairro: string | null
          celular: string | null
          cep: string | null
          cidade: string | null
          codigo: string
          complemento: string | null
          contribuinte: string | null
          created_at: string
          data_nascimento: string | null
          documento: string | null
          email: string | null
          email_nfe: string | null
          fone: string | null
          id: string
          inscricao_estadual: string | null
          logradouro: string | null
          nome: string
          nome_busca: string | null
          nome_fantasia: string | null
          numero: string | null
          observacao: string | null
          rg: string | null
          tipo_pessoa: Database["public"]["Enums"]["tipo_pessoa"]
          uf: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          bairro?: string | null
          celular?: string | null
          cep?: string | null
          cidade?: string | null
          codigo: string
          complemento?: string | null
          contribuinte?: string | null
          created_at?: string
          data_nascimento?: string | null
          documento?: string | null
          email?: string | null
          email_nfe?: string | null
          fone?: string | null
          id?: string
          inscricao_estadual?: string | null
          logradouro?: string | null
          nome: string
          nome_busca?: never
          nome_fantasia?: string | null
          numero?: string | null
          observacao?: string | null
          rg?: string | null
          tipo_pessoa: Database["public"]["Enums"]["tipo_pessoa"]
          uf?: string | null
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          bairro?: string | null
          celular?: string | null
          cep?: string | null
          cidade?: string | null
          codigo?: string
          complemento?: string | null
          contribuinte?: string | null
          created_at?: string
          data_nascimento?: string | null
          documento?: string | null
          email?: string | null
          email_nfe?: string | null
          fone?: string | null
          id?: string
          inscricao_estadual?: string | null
          logradouro?: string | null
          nome?: string
          nome_busca?: never
          nome_fantasia?: string | null
          numero?: string | null
          observacao?: string | null
          rg?: string | null
          tipo_pessoa?: Database["public"]["Enums"]["tipo_pessoa"]
          uf?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      fornecedor_contato: {
        Row: {
          created_at: string
          email: string | null
          fornecedor_id: string
          id: string
          nome: string
          observacao: string | null
          telefone: string | null
          tipo: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email?: string | null
          fornecedor_id: string
          id?: string
          nome: string
          observacao?: string | null
          telefone?: string | null
          tipo?: string | null
        }
        Update: {
          created_at?: string
          email?: string | null
          fornecedor_id?: string
          id?: string
          nome?: string
          observacao?: string | null
          telefone?: string | null
          tipo?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "fornecedor_contato_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedor"
            referencedColumns: ["id"]
          },
        ]
      }
      importacao_apuracao: {
        Row: {
          arquivo_nome: string
          hash_sha256: string
          id: string
          importado_em: string
          importado_por: string | null
          linhas: number | null
          observacao: string | null
        }
        ComputedFields: never
        Insert: {
          arquivo_nome: string
          hash_sha256: string
          id?: string
          importado_em?: string
          importado_por?: string | null
          linhas?: number | null
          observacao?: string | null
        }
        Update: {
          arquivo_nome?: string
          hash_sha256?: string
          id?: string
          importado_em?: string
          importado_por?: string | null
          linhas?: number | null
          observacao?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "importacao_apuracao_importado_por_fkey"
            columns: ["importado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      importacao_extrato: {
        Row: {
          arquivo_nome: string
          conta_id: string
          hash_sha256: string
          id: string
          importado_em: string
          importado_por: string | null
          linhas: number | null
          linhas_novas: number | null
          periodo_fim: string | null
          periodo_ini: string | null
        }
        ComputedFields: never
        Insert: {
          arquivo_nome: string
          conta_id: string
          hash_sha256: string
          id?: string
          importado_em?: string
          importado_por?: string | null
          linhas?: number | null
          linhas_novas?: number | null
          periodo_fim?: string | null
          periodo_ini?: string | null
        }
        Update: {
          arquivo_nome?: string
          conta_id?: string
          hash_sha256?: string
          id?: string
          importado_em?: string
          importado_por?: string | null
          linhas?: number | null
          linhas_novas?: number | null
          periodo_fim?: string | null
          periodo_ini?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "importacao_extrato_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "importacao_extrato_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "importacao_extrato_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "importacao_extrato_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "importacao_extrato_importado_por_fkey"
            columns: ["importado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      lancamento: {
        Row: {
          automatico: boolean
          cancelado: boolean
          cancelado_motivo: string | null
          categoria_id: string | null
          centro_custo_id: string | null
          cliente_id: string | null
          competencia: string
          compra_id: string | null
          conta_prevista_id: string | null
          contraparte_entidade_id: string | null
          contraparte_id: string | null
          created_at: string
          criado_por: string | null
          descricao: string
          documento: string | null
          emissao: string
          entidade_id: string
          fornecedor_id: string | null
          id: string
          modelo_id: string | null
          natureza: Database["public"]["Enums"]["natureza_lancamento"]
          parcela: number
          parcela_total: number
          pelo_extrato: boolean
          pessoa_id: string | null
          transferencia_par_id: string | null
          updated_at: string
          valor: number
          vencimento: string
          venda_balcao_id: string | null
          venda_id: string | null
        }
        ComputedFields: never
        Insert: {
          automatico?: boolean
          cancelado?: boolean
          cancelado_motivo?: string | null
          categoria_id?: string | null
          centro_custo_id?: string | null
          cliente_id?: string | null
          competencia: string
          compra_id?: string | null
          conta_prevista_id?: string | null
          contraparte_entidade_id?: string | null
          contraparte_id?: string | null
          created_at?: string
          criado_por?: string | null
          descricao: string
          documento?: string | null
          emissao?: string
          entidade_id: string
          fornecedor_id?: string | null
          id?: string
          modelo_id?: string | null
          natureza: Database["public"]["Enums"]["natureza_lancamento"]
          parcela?: number
          parcela_total?: number
          pelo_extrato?: boolean
          pessoa_id?: string | null
          transferencia_par_id?: string | null
          updated_at?: string
          valor: number
          vencimento: string
          venda_balcao_id?: string | null
          venda_id?: string | null
        }
        Update: {
          automatico?: boolean
          cancelado?: boolean
          cancelado_motivo?: string | null
          categoria_id?: string | null
          centro_custo_id?: string | null
          cliente_id?: string | null
          competencia?: string
          compra_id?: string | null
          conta_prevista_id?: string | null
          contraparte_entidade_id?: string | null
          contraparte_id?: string | null
          created_at?: string
          criado_por?: string | null
          descricao?: string
          documento?: string | null
          emissao?: string
          entidade_id?: string
          fornecedor_id?: string | null
          id?: string
          modelo_id?: string | null
          natureza?: Database["public"]["Enums"]["natureza_lancamento"]
          parcela?: number
          parcela_total?: number
          pelo_extrato?: boolean
          pessoa_id?: string | null
          transferencia_par_id?: string | null
          updated_at?: string
          valor?: number
          vencimento?: string
          venda_balcao_id?: string | null
          venda_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lancamento_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categoria"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_centro_custo_id_fkey"
            columns: ["centro_custo_id"]
            isOneToOne: false
            referencedRelation: "centro_custo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_ciclo_caixa"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "lancamento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_dossie"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "lancamento_conta_prevista_id_fkey"
            columns: ["conta_prevista_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_conta_prevista_id_fkey"
            columns: ["conta_prevista_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "lancamento_conta_prevista_id_fkey"
            columns: ["conta_prevista_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "lancamento_conta_prevista_id_fkey"
            columns: ["conta_prevista_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "lancamento_contraparte_entidade_id_fkey"
            columns: ["contraparte_entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_contraparte_entidade_id_fkey"
            columns: ["contraparte_entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lancamento_contraparte_entidade_id_fkey"
            columns: ["contraparte_entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_contraparte_entidade_id_fkey"
            columns: ["contraparte_entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_contraparte_id_fkey"
            columns: ["contraparte_id"]
            isOneToOne: false
            referencedRelation: "contraparte"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_fornecedor_id_fkey"
            columns: ["fornecedor_id"]
            isOneToOne: false
            referencedRelation: "fornecedor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_modelo_id_fkey"
            columns: ["modelo_id"]
            isOneToOne: false
            referencedRelation: "lancamento_modelo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_transferencia_par_id_fkey"
            columns: ["transferencia_par_id"]
            isOneToOne: false
            referencedRelation: "lancamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_transferencia_par_id_fkey"
            columns: ["transferencia_par_id"]
            isOneToOne: false
            referencedRelation: "vw_lancamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_transferencia_par_id_fkey"
            columns: ["transferencia_par_id"]
            isOneToOne: false
            referencedRelation: "vw_venda_balcao"
            referencedColumns: ["lancamento_id"]
          },
          {
            foreignKeyName: "lancamento_venda_balcao_id_fkey"
            columns: ["venda_balcao_id"]
            isOneToOne: false
            referencedRelation: "venda_balcao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_venda_balcao_id_fkey"
            columns: ["venda_balcao_id"]
            isOneToOne: false
            referencedRelation: "vw_venda_balcao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["id"]
          },
        ]
      }
      lancamento_modelo: {
        Row: {
          ativo: boolean
          categoria_id: string
          conta_id: string | null
          created_at: string
          criado_por: string | null
          descricao: string
          dia: number
          entidade_id: string
          id: string
          padrao: string | null
          updated_at: string
          valor_previsto: number
          valor_variavel: boolean
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          categoria_id: string
          conta_id?: string | null
          created_at?: string
          criado_por?: string | null
          descricao: string
          dia: number
          entidade_id: string
          id?: string
          padrao?: string | null
          updated_at?: string
          valor_previsto: number
          valor_variavel?: boolean
        }
        Update: {
          ativo?: boolean
          categoria_id?: string
          conta_id?: string | null
          created_at?: string
          criado_por?: string | null
          descricao?: string
          dia?: number
          entidade_id?: string
          id?: string
          padrao?: string | null
          updated_at?: string
          valor_previsto?: number
          valor_variavel?: boolean
        }
        Relationships: [
          {
            foreignKeyName: "lancamento_modelo_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categoria"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_modelo_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_modelo_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "lancamento_modelo_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "lancamento_modelo_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "lancamento_modelo_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_modelo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_modelo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lancamento_modelo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_modelo_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      leva: {
        Row: {
          created_at: string
          data_envio: string | null
          entidade_id: string
          id: string
          numero: number
          observacao: string | null
          situacao: Database["public"]["Enums"]["situacao_leva"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data_envio?: string | null
          entidade_id: string
          id?: string
          numero: number
          observacao?: string | null
          situacao?: Database["public"]["Enums"]["situacao_leva"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          data_envio?: string | null
          entidade_id?: string
          id?: string
          numero?: number
          observacao?: string | null
          situacao?: Database["public"]["Enums"]["situacao_leva"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "leva_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leva_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "leva_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "leva_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      lote: {
        Row: {
          created_at: string
          entidade_id: string
          id: string
          leva_id: string | null
          numero_controle: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entidade_id: string
          id?: string
          leva_id?: string | null
          numero_controle: number
        }
        Update: {
          created_at?: string
          entidade_id?: string
          id?: string
          leva_id?: string | null
          numero_controle?: number
        }
        Relationships: [
          {
            foreignKeyName: "lote_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lote_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lote_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "lote_leva_id_fkey"
            columns: ["leva_id"]
            isOneToOne: false
            referencedRelation: "leva"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_leva_id_fkey"
            columns: ["leva_id"]
            isOneToOne: false
            referencedRelation: "vw_margem_leva"
            referencedColumns: ["leva_id"]
          },
        ]
      }
      notificacao: {
        Row: {
          autor_id: string | null
          created_at: string
          demanda_id: string
          id: string
          lida_em: string | null
          referencia: string | null
          texto: string
          tipo: string
          usuario_id: string
        }
        ComputedFields: never
        Insert: {
          autor_id?: string | null
          created_at?: string
          demanda_id: string
          id?: string
          lida_em?: string | null
          referencia?: string | null
          texto: string
          tipo: string
          usuario_id: string
        }
        Update: {
          autor_id?: string | null
          created_at?: string
          demanda_id?: string
          id?: string
          lida_em?: string | null
          referencia?: string | null
          texto?: string
          tipo?: string
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notificacao_autor_id_fkey"
            columns: ["autor_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacao_demanda_id_fkey"
            columns: ["demanda_id"]
            isOneToOne: false
            referencedRelation: "demanda"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "notificacao_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      parametro: {
        Row: {
          chave: string
          created_at: string
          id: string
          observacao: string | null
          valor: number
          vigencia_fim: string | null
          vigencia_ini: string
        }
        ComputedFields: never
        Insert: {
          chave: string
          created_at?: string
          id?: string
          observacao?: string | null
          valor: number
          vigencia_fim?: string | null
          vigencia_ini: string
        }
        Update: {
          chave?: string
          created_at?: string
          id?: string
          observacao?: string | null
          valor?: number
          vigencia_fim?: string | null
          vigencia_ini?: string
        }
        Relationships: []
      }
      pessoa: {
        Row: {
          bairro: string | null
          cep: string | null
          cidade: string | null
          complemento: string | null
          cpf: string
          created_at: string
          data_nascimento: string | null
          email: string | null
          id: string
          logradouro: string | null
          nome: string
          nome_busca: string | null
          numero: string | null
          observacao: string | null
          telefone: string | null
          uf: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          cpf: string
          created_at?: string
          data_nascimento?: string | null
          email?: string | null
          id?: string
          logradouro?: string | null
          nome: string
          nome_busca?: never
          numero?: string | null
          observacao?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
        }
        Update: {
          bairro?: string | null
          cep?: string | null
          cidade?: string | null
          complemento?: string | null
          cpf?: string
          created_at?: string
          data_nascimento?: string | null
          email?: string | null
          id?: string
          logradouro?: string | null
          nome?: string
          nome_busca?: never
          numero?: string | null
          observacao?: string | null
          telefone?: string | null
          uf?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      remessa: {
        Row: {
          comprador_id: string | null
          comprador_nome: string | null
          criada_em: string
          criada_por: string | null
          entidade_id: string
          enviada_em: string | null
          id: string
          metal: string
          numero: number
          observacao: string | null
          situacao: string
        }
        ComputedFields: never
        Insert: {
          comprador_id?: string | null
          comprador_nome?: string | null
          criada_em?: string
          criada_por?: string | null
          entidade_id: string
          enviada_em?: string | null
          id?: string
          metal?: string
          numero: number
          observacao?: string | null
          situacao?: string
        }
        Update: {
          comprador_id?: string | null
          comprador_nome?: string | null
          criada_em?: string
          criada_por?: string | null
          entidade_id?: string
          enviada_em?: string | null
          id?: string
          metal?: string
          numero?: number
          observacao?: string | null
          situacao?: string
        }
        Relationships: [
          {
            foreignKeyName: "remessa_comprador_id_fkey"
            columns: ["comprador_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessa_criada_por_fkey"
            columns: ["criada_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessa_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessa_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "remessa_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "remessa_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      remessa_adicional: {
        Row: {
          criado_em: string
          criado_por: string | null
          descricao: string
          gramas_brutas: number
          gramas_finas: number | null
          id: string
          pureza: number | null
          remessa_id: string
          teor_id: number
        }
        ComputedFields: never
        Insert: {
          criado_em?: string
          criado_por?: string | null
          descricao: string
          gramas_brutas: number
          gramas_finas?: never
          id?: string
          pureza?: number | null
          remessa_id: string
          teor_id: number
        }
        Update: {
          criado_em?: string
          criado_por?: string | null
          descricao?: string
          gramas_brutas?: number
          gramas_finas?: never
          id?: string
          pureza?: number | null
          remessa_id?: string
          teor_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "remessa_adicional_remessa_id_fkey"
            columns: ["remessa_id"]
            isOneToOne: false
            referencedRelation: "remessa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessa_adicional_teor_id_fkey"
            columns: ["teor_id"]
            isOneToOne: false
            referencedRelation: "teor"
            referencedColumns: ["id"]
          },
        ]
      }
      remessa_avulsa: {
        Row: {
          atualizado_em: string
          criado_em: string
          criado_por: string | null
          entidade_id: string
          id: string
          nome: string
          observacao: string | null
        }
        ComputedFields: never
        Insert: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          entidade_id: string
          id?: string
          nome: string
          observacao?: string | null
        }
        Update: {
          atualizado_em?: string
          criado_em?: string
          criado_por?: string | null
          entidade_id?: string
          id?: string
          nome?: string
          observacao?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "remessa_avulsa_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessa_avulsa_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "remessa_avulsa_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "remessa_avulsa_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      remessa_avulsa_item: {
        Row: {
          avulsa_id: string
          gramas_brutas: number
          gramas_finas: number | null
          pureza: number
          teor_id: number
        }
        ComputedFields: never
        Insert: {
          avulsa_id: string
          gramas_brutas: number
          gramas_finas?: never
          pureza: number
          teor_id: number
        }
        Update: {
          avulsa_id?: string
          gramas_brutas?: number
          gramas_finas?: never
          pureza?: number
          teor_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "remessa_avulsa_item_avulsa_id_fkey"
            columns: ["avulsa_id"]
            isOneToOne: false
            referencedRelation: "remessa_avulsa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessa_avulsa_item_teor_id_fkey"
            columns: ["teor_id"]
            isOneToOne: false
            referencedRelation: "teor"
            referencedColumns: ["id"]
          },
        ]
      }
      remessa_compra: {
        Row: {
          compra_id: string
          faltando: string[]
          parte: string
          remessa_id: string
        }
        ComputedFields: never
        Insert: {
          compra_id: string
          faltando?: string[]
          parte?: string
          remessa_id: string
        }
        Update: {
          compra_id?: string
          faltando?: string[]
          parte?: string
          remessa_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "remessa_compra_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessa_compra_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_ciclo_caixa"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "remessa_compra_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "remessa_compra_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_dossie"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "remessa_compra_remessa_id_fkey"
            columns: ["remessa_id"]
            isOneToOne: false
            referencedRelation: "remessa"
            referencedColumns: ["id"]
          },
        ]
      }
      teor: {
        Row: {
          aproximado: boolean
          id: number
          metal: Database["public"]["Enums"]["metal"]
          ordem: number
          pureza: number
          rotulo: string
        }
        ComputedFields: never
        Insert: {
          aproximado?: boolean
          id: number
          metal: Database["public"]["Enums"]["metal"]
          ordem: number
          pureza: number
          rotulo: string
        }
        Update: {
          aproximado?: boolean
          id?: number
          metal?: Database["public"]["Enums"]["metal"]
          ordem?: number
          pureza?: number
          rotulo?: string
        }
        Relationships: []
      }
      transferencia: {
        Row: {
          cancelada: boolean
          cancelada_em: string | null
          cancelada_motivo: string | null
          cancelada_por: string | null
          conta_destino_id: string
          conta_origem_id: string
          created_at: string
          criado_por: string | null
          data: string
          descricao: string | null
          id: string
          lancamento_entrada_id: string | null
          lancamento_saida_id: string | null
          valor: number
        }
        ComputedFields: never
        Insert: {
          cancelada?: boolean
          cancelada_em?: string | null
          cancelada_motivo?: string | null
          cancelada_por?: string | null
          conta_destino_id: string
          conta_origem_id: string
          created_at?: string
          criado_por?: string | null
          data: string
          descricao?: string | null
          id?: string
          lancamento_entrada_id?: string | null
          lancamento_saida_id?: string | null
          valor: number
        }
        Update: {
          cancelada?: boolean
          cancelada_em?: string | null
          cancelada_motivo?: string | null
          cancelada_por?: string | null
          conta_destino_id?: string
          conta_origem_id?: string
          created_at?: string
          criado_por?: string | null
          data?: string
          descricao?: string | null
          id?: string
          lancamento_entrada_id?: string | null
          lancamento_saida_id?: string | null
          valor?: number
        }
        Relationships: [
          {
            foreignKeyName: "transferencia_cancelada_por_fkey"
            columns: ["cancelada_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_conta_destino_id_fkey"
            columns: ["conta_destino_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_conta_destino_id_fkey"
            columns: ["conta_destino_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "transferencia_conta_destino_id_fkey"
            columns: ["conta_destino_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "transferencia_conta_destino_id_fkey"
            columns: ["conta_destino_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "transferencia_conta_origem_id_fkey"
            columns: ["conta_origem_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_conta_origem_id_fkey"
            columns: ["conta_origem_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "transferencia_conta_origem_id_fkey"
            columns: ["conta_origem_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "transferencia_conta_origem_id_fkey"
            columns: ["conta_origem_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "transferencia_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_lancamento_entrada_id_fkey"
            columns: ["lancamento_entrada_id"]
            isOneToOne: false
            referencedRelation: "lancamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_lancamento_entrada_id_fkey"
            columns: ["lancamento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_lancamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_lancamento_entrada_id_fkey"
            columns: ["lancamento_entrada_id"]
            isOneToOne: false
            referencedRelation: "vw_venda_balcao"
            referencedColumns: ["lancamento_id"]
          },
          {
            foreignKeyName: "transferencia_lancamento_saida_id_fkey"
            columns: ["lancamento_saida_id"]
            isOneToOne: false
            referencedRelation: "lancamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_lancamento_saida_id_fkey"
            columns: ["lancamento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_lancamento"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "transferencia_lancamento_saida_id_fkey"
            columns: ["lancamento_saida_id"]
            isOneToOne: false
            referencedRelation: "vw_venda_balcao"
            referencedColumns: ["lancamento_id"]
          },
        ]
      }
      usuario: {
        Row: {
          ativo: boolean
          created_at: string
          id: string
          nome: string
          papel: Database["public"]["Enums"]["papel_usuario"]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ativo?: boolean
          created_at?: string
          id: string
          nome: string
          papel?: Database["public"]["Enums"]["papel_usuario"]
          updated_at?: string
        }
        Update: {
          ativo?: boolean
          created_at?: string
          id?: string
          nome?: string
          papel?: Database["public"]["Enums"]["papel_usuario"]
          updated_at?: string
        }
        Relationships: []
      }
      usuario_entidade: {
        Row: {
          created_at: string
          entidade_id: string
          usuario_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          entidade_id: string
          usuario_id: string
        }
        Update: {
          created_at?: string
          entidade_id?: string
          usuario_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "usuario_entidade_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "usuario_entidade_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "usuario_entidade_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "usuario_entidade_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "usuario_entidade_usuario_id_fkey"
            columns: ["usuario_id"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
        ]
      }
      venda: {
        Row: {
          contraparte_id: string
          created_at: string
          data: string | null
          entidade_id: string
          id: string
          leva_id: string | null
          peso_fino_total: number | null
          updated_at: string
          valor: number | null
        }
        ComputedFields: never
        Insert: {
          contraparte_id: string
          created_at?: string
          data?: string | null
          entidade_id: string
          id?: string
          leva_id?: string | null
          peso_fino_total?: number | null
          updated_at?: string
          valor?: number | null
        }
        Update: {
          contraparte_id?: string
          created_at?: string
          data?: string | null
          entidade_id?: string
          id?: string
          leva_id?: string | null
          peso_fino_total?: number | null
          updated_at?: string
          valor?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "venda_contraparte_id_fkey"
            columns: ["contraparte_id"]
            isOneToOne: false
            referencedRelation: "contraparte"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "venda_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "venda_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "venda_leva_id_fkey"
            columns: ["leva_id"]
            isOneToOne: false
            referencedRelation: "leva"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_leva_id_fkey"
            columns: ["leva_id"]
            isOneToOne: false
            referencedRelation: "vw_margem_leva"
            referencedColumns: ["leva_id"]
          },
        ]
      }
      venda_balcao: {
        Row: {
          a_prazo: boolean
          cancelada_motivo: string | null
          cliente_id: string | null
          competencia: string | null
          conta_id: string | null
          created_at: string
          criado_por: string | null
          data: string
          desconto: number
          entidade_id: string
          forma_recebimento: string
          id: string
          nf_saida: string | null
          nf_saida_chave: string | null
          numero: number
          observacao: string | null
          pesos_lidos_em: string | null
          situacao: string
          updated_at: string
          vencimento: string | null
        }
        ComputedFields: never
        Insert: {
          a_prazo?: boolean
          cancelada_motivo?: string | null
          cliente_id?: string | null
          competencia?: never
          conta_id?: string | null
          created_at?: string
          criado_por?: string | null
          data?: string
          desconto?: number
          entidade_id: string
          forma_recebimento?: string
          id?: string
          nf_saida?: string | null
          nf_saida_chave?: string | null
          numero?: never
          observacao?: string | null
          pesos_lidos_em?: string | null
          situacao?: string
          updated_at?: string
          vencimento?: string | null
        }
        Update: {
          a_prazo?: boolean
          cancelada_motivo?: string | null
          cliente_id?: string | null
          competencia?: never
          conta_id?: string | null
          created_at?: string
          criado_por?: string | null
          data?: string
          desconto?: number
          entidade_id?: string
          forma_recebimento?: string
          id?: string
          nf_saida?: string | null
          nf_saida_chave?: string | null
          numero?: never
          observacao?: string | null
          pesos_lidos_em?: string | null
          situacao?: string
          updated_at?: string
          vencimento?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "venda_balcao_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "venda_balcao_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "venda_balcao_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "venda_balcao_criado_por_fkey"
            columns: ["criado_por"]
            isOneToOne: false
            referencedRelation: "usuario"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "venda_balcao_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "venda_balcao_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      venda_balcao_item: {
        Row: {
          created_at: string
          descricao: string
          id: string
          peso_g: number | null
          quantidade: number
          teor_id: number | null
          valor_total: number | null
          valor_unitario: number
          venda_balcao_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          descricao: string
          id?: string
          peso_g?: number | null
          quantidade: number
          teor_id?: number | null
          valor_total?: never
          valor_unitario: number
          venda_balcao_id: string
        }
        Update: {
          created_at?: string
          descricao?: string
          id?: string
          peso_g?: number | null
          quantidade?: number
          teor_id?: number | null
          valor_total?: never
          valor_unitario?: number
          venda_balcao_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venda_balcao_item_teor_id_fkey"
            columns: ["teor_id"]
            isOneToOne: false
            referencedRelation: "teor"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_item_venda_balcao_id_fkey"
            columns: ["venda_balcao_id"]
            isOneToOne: false
            referencedRelation: "venda_balcao"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_item_venda_balcao_id_fkey"
            columns: ["venda_balcao_id"]
            isOneToOne: false
            referencedRelation: "vw_venda_balcao"
            referencedColumns: ["id"]
          },
        ]
      }
      venda_nota: {
        Row: {
          id: string
          numero: string
          venda_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          numero: string
          venda_id: string
        }
        Update: {
          id?: string
          numero?: string
          venda_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "venda_nota_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      vw_acumulado_mensal: {
        Row: {
          competencia: string | null
          cpf: string | null
          entidade_id: string | null
          nome: string | null
          pessoa_id: string | null
          qtd_operacoes: number | null
          teto: number | null
          total_mes: number | null
          uso_do_teto: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "compra_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoa"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_aging: {
        Row: {
          entidade_id: string | null
          entidade_nome: string | null
          faixa: string | null
          natureza: Database["public"]["Enums"]["natureza_lancamento"] | null
          titulos: number | null
          total: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      vw_baixa_pendente: {
        Row: {
          baixa_id: string | null
          conta_id: string | null
          data: string | null
          descricao: string | null
          entidade_id: string | null
          natureza: Database["public"]["Enums"]["natureza_lancamento"] | null
          valor: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "baixa_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "baixa_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "baixa_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "baixa_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      vw_capital_empatado: {
        Row: {
          acima_60_dias: number | null
          capital_na_rua: number | null
          compras_em_aberto: number | null
          dias_maximo: number | null
          dias_medios: number | null
          entidade_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      vw_ciclo_caixa: {
        Row: {
          compra_id: string | null
          data_compra: string | null
          data_envio: string | null
          data_venda: string | null
          dias_ate_embarque: number | null
          dias_ate_recebimento: number | null
          dias_ate_venda: number | null
          dias_no_giro: number | null
          em_aberto: boolean | null
          entidade_id: string | null
          leva: number | null
          ultimo_recebimento: string | null
          valor_pago: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      vw_compra: {
        Row: {
          cliente_id: string | null
          competencia: string | null
          composicao: string | null
          comprador: string | null
          comprador_cor: string | null
          comprador_documento: string | null
          comprador_id: string | null
          comprador_nome: string | null
          cpf: string | null
          created_at: string | null
          custo_grama_bruta: number | null
          custo_grama_fina_apurada: number | null
          custo_grama_fina_declarada: number | null
          data: string | null
          desvio_gramas_finas: number | null
          desvio_teor: number | null
          entidade_id: string | null
          enviado: boolean | null
          forma_pagamento: Database["public"]["Enums"]["forma_pagamento"] | null
          gramas_brutas: number | null
          gramas_finas_apuradas: number | null
          gramas_finas_declaradas: number | null
          id: string | null
          leva_id: string | null
          lote_id: string | null
          nf_entrada: string | null
          nf_entrada_chave: string | null
          numero_controle: number | null
          peso_bruto_g: number | null
          peso_ouro_g: number | null
          peso_outros_g: number | null
          pessoa_id: string | null
          pessoa_nome: string | null
          situacao: Database["public"]["Enums"]["situacao_compra"] | null
          teor_apurado: number | null
          teor_declarado_medio: number | null
          valor_pago: number | null
          venda_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "apuracao_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_comprador_id_fkey"
            columns: ["comprador_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "compra_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "compra_lote_fk"
            columns: ["lote_id"]
            isOneToOne: false
            referencedRelation: "lote"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "compra_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_leva_id_fkey"
            columns: ["leva_id"]
            isOneToOne: false
            referencedRelation: "leva"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lote_leva_id_fkey"
            columns: ["leva_id"]
            isOneToOne: false
            referencedRelation: "vw_margem_leva"
            referencedColumns: ["leva_id"]
          },
        ]
      }
      vw_dossie: {
        Row: {
          completo: boolean | null
          compra_id: string | null
          tem_comprovante: boolean | null
          tem_danfe: boolean | null
          tem_ficha: boolean | null
          tem_foto_balanca: boolean | null
          tem_identidade: boolean | null
        }
        ComputedFields: never
        Relationships: []
      }
      vw_dre: {
        Row: {
          categoria_codigo: string | null
          categoria_nome: string | null
          competencia: string | null
          entidade_id: string | null
          entidade_nome: string | null
          natureza: Database["public"]["Enums"]["natureza_lancamento"] | null
          titulos: number | null
          valor: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      vw_extrato_pendente: {
        Row: {
          conta_id: string | null
          conta_nome: string | null
          data: string | null
          descricao: string | null
          entidade_id: string | null
          extrato_item_id: string | null
          memo: string | null
          natureza_esperada:
            | Database["public"]["Enums"]["natureza_lancamento"]
            | null
          valor: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "extrato_item_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "extrato_item_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "extrato_item_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "extrato_item_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
        ]
      }
      vw_fluxo_caixa: {
        Row: {
          data: string | null
          entidade_id: string | null
          natureza: Database["public"]["Enums"]["natureza_lancamento"] | null
          operacional: boolean | null
          tipo: string | null
          valor: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      vw_lancamento: {
        Row: {
          automatico: boolean | null
          cancelado: boolean | null
          categoria_codigo: string | null
          categoria_id: string | null
          categoria_nome: string | null
          centro_custo_id: string | null
          competencia: string | null
          compra_id: string | null
          contraparte_id: string | null
          descricao: string | null
          dias_atraso: number | null
          documento: string | null
          emissao: string | null
          entidade_id: string | null
          entidade_nome: string | null
          id: string | null
          natureza: Database["public"]["Enums"]["natureza_lancamento"] | null
          operacional: boolean | null
          parcela: number | null
          parcela_total: number | null
          pessoa_id: string | null
          saldo: number | null
          situacao: string | null
          ultima_baixa: string | null
          valor: number | null
          valor_baixado: number | null
          valor_movimentado: number | null
          vencimento: string | null
          venda_id: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "lancamento_categoria_id_fkey"
            columns: ["categoria_id"]
            isOneToOne: false
            referencedRelation: "categoria"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_centro_custo_id_fkey"
            columns: ["centro_custo_id"]
            isOneToOne: false
            referencedRelation: "centro_custo"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_ciclo_caixa"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "lancamento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_compra"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_compra_id_fkey"
            columns: ["compra_id"]
            isOneToOne: false
            referencedRelation: "vw_dossie"
            referencedColumns: ["compra_id"]
          },
          {
            foreignKeyName: "lancamento_contraparte_id_fkey"
            columns: ["contraparte_id"]
            isOneToOne: false
            referencedRelation: "contraparte"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_pessoa_id_fkey"
            columns: ["pessoa_id"]
            isOneToOne: false
            referencedRelation: "pessoa"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_venda_id_fkey"
            columns: ["venda_id"]
            isOneToOne: false
            referencedRelation: "venda"
            referencedColumns: ["id"]
          },
        ]
      }
      vw_margem_leva: {
        Row: {
          custo_total: number | null
          data_envio: string | null
          entidade_id: string | null
          gramas_finas_apuradas: number | null
          leva_id: string | null
          margem_bruta: number | null
          margem_percentual: number | null
          numero: number | null
          qtd_compras: number | null
          recebido: number | null
          receita_venda: number | null
          situacao: Database["public"]["Enums"]["situacao_leva"] | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "leva_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "leva_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "leva_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "leva_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      vw_movimento_ouro: {
        Row: {
          apurado: boolean | null
          compra_id: string | null
          data: string | null
          entidade_id: string | null
          gramas_finas: number | null
          leva_id: string | null
          tipo: string | null
          valor: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      vw_painel_financeiro: {
        Row: {
          a_pagar_7_dias: number | null
          a_pagar_aberto: number | null
          a_pagar_vencido: number | null
          a_receber_aberto: number | null
          a_receber_vencido: number | null
          alertas_aviso: number | null
          alertas_bloqueio: number | null
          entidade_id: string | null
          entidade_nome: string | null
          extrato_a_conciliar: number | null
          saldo_hoje: number | null
        }
        ComputedFields: never
        Insert: {
          a_pagar_7_dias?: never
          a_pagar_aberto?: never
          a_pagar_vencido?: never
          a_receber_aberto?: never
          a_receber_vencido?: never
          alertas_aviso?: never
          alertas_bloqueio?: never
          entidade_id?: string | null
          entidade_nome?: string | null
          extrato_a_conciliar?: never
          saldo_hoje?: never
        }
        Update: {
          a_pagar_7_dias?: never
          a_pagar_aberto?: never
          a_pagar_vencido?: never
          a_receber_aberto?: never
          a_receber_vencido?: never
          alertas_aviso?: never
          alertas_bloqueio?: never
          entidade_id?: string | null
          entidade_nome?: string | null
          extrato_a_conciliar?: never
          saldo_hoje?: never
        }
        Relationships: []
      }
      vw_resultado_mensal: {
        Row: {
          competencia: string | null
          despesas: number | null
          entidade_id: string | null
          entidade_nome: string | null
          receitas: number | null
          resultado: number | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "lancamento_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      vw_saldo_conta: {
        Row: {
          banco: string | null
          conta_id: string | null
          conta_nome: string | null
          data_inicial: string | null
          diferenca: number | null
          entidade_id: string | null
          linhas_nao_conciliadas: number | null
          saldo_extrato: number | null
          saldo_inicial: number | null
          saldo_sistema: number | null
          saldo_sistema_no_extrato: number | null
          ultimo_extrato: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "conta_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
      vw_saldo_ouro: {
        Row: {
          entidade_id: string | null
          parcela_estimada: number | null
          saldo_gramas_finas: number | null
          ultima_movimentacao: string | null
        }
        ComputedFields: never
        Relationships: []
      }
      vw_transferencia: {
        Row: {
          cancelada: boolean | null
          cancelada_em: string | null
          cancelada_motivo: string | null
          conciliada: boolean | null
          created_at: string | null
          data: string | null
          descricao: string | null
          destino_banco: string | null
          destino_conta_id: string | null
          destino_conta_nome: string | null
          destino_entidade_id: string | null
          destino_entidade_nome: string | null
          id: string | null
          origem_banco: string | null
          origem_conta_id: string | null
          origem_conta_nome: string | null
          origem_entidade_id: string | null
          origem_entidade_nome: string | null
          valor: number | null
        }
        ComputedFields: never
        Relationships: []
      }
      vw_venda_balcao: {
        Row: {
          a_prazo: boolean | null
          cancelada_motivo: string | null
          cliente_documento: string | null
          cliente_id: string | null
          cliente_nome: string | null
          competencia: string | null
          conta_id: string | null
          created_at: string | null
          data: string | null
          desconto: number | null
          entidade_id: string | null
          forma_recebimento: string | null
          id: string | null
          itens_sem_peso: number | null
          lancamento_id: string | null
          nf_saida: string | null
          nf_saida_chave: string | null
          numero: number | null
          observacao: string | null
          peso_g: number | null
          qtd_itens: number | null
          resumo_itens: string | null
          situacao: string | null
          teores: string | null
          titulo_saldo: number | null
          titulo_situacao: string | null
          total: number | null
          total_bruto: number | null
          vencimento: string | null
        }
        ComputedFields: never
        Relationships: [
          {
            foreignKeyName: "venda_balcao_cliente_id_fkey"
            columns: ["cliente_id"]
            isOneToOne: false
            referencedRelation: "cliente"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "conta"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_saldo_conta"
            referencedColumns: ["conta_id"]
          },
          {
            foreignKeyName: "venda_balcao_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_conta_id"]
          },
          {
            foreignKeyName: "venda_balcao_conta_id_fkey"
            columns: ["conta_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_conta_id"]
          },
          {
            foreignKeyName: "venda_balcao_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "entidade"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "venda_balcao_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_painel_financeiro"
            referencedColumns: ["entidade_id"]
          },
          {
            foreignKeyName: "venda_balcao_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["destino_entidade_id"]
          },
          {
            foreignKeyName: "venda_balcao_entidade_id_fkey"
            columns: ["entidade_id"]
            isOneToOne: false
            referencedRelation: "vw_transferencia"
            referencedColumns: ["origem_entidade_id"]
          },
        ]
      }
    }
    Functions: {
      fn_acumulado_mes: {
        Args: {
          p_data: string
          p_entidade_id: string
          p_excluir_compra?: string
          p_pessoa_id: string
        }
        Returns: number
      }
      fn_autores_lancamentos: {
        Args: { p_ids: string[] }
        Returns: {
          autor: string
          lancado_em: string
          lancamento_id: string
        }[]
      }
      fn_avaliar_compra: { Args: { p_compra_id: string }; Returns: number }
      fn_avisar_prazos_demandas: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      fn_baixar_pelo_extrato: {
        Args: { p_extrato: string; p_lancamentos: string[] }
        Returns: number
      }
      fn_bling_cancelar_nota: {
        Args: {
          p_bling_id: number
          p_chave?: string
          p_entidade: string
          p_numero?: string
          p_origem: string
          p_tipo?: number
        }
        Returns: string
      }
      fn_bling_completar_venda: {
        Args: { p_itens: Json; p_venda: string }
        Returns: number
      }
      fn_bling_conexoes: {
        Args: Record<PropertyKey, never>
        Returns: {
          chave: string
          conectado: boolean
          entidade_id: string
          ultima_varredura_em: string
        }[]
      }
      fn_bling_consumir_estado: {
        Args: { p_state: string }
        Returns: {
          chave: string
          entidade_id: string
          usuario_id: string
          voltar_para: string
        }[]
      }
      fn_bling_credenciais: {
        Args: { p_entidade: string }
        Returns: {
          access_expira_em: string
          access_token: string
          chave: string
          refresh_token: string
        }[]
      }
      fn_bling_desconectar: {
        Args: { p_entidade: string; p_motivo: string }
        Returns: undefined
      }
      fn_bling_devolver_compra: {
        Args: {
          p_chaves: string[]
          p_entidade: string
          p_numero: string
          p_valor: number
        }
        Returns: Json
      }
      fn_bling_disparar_varredura: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      fn_bling_gravar_tokens: {
        Args: {
          p_access_token: string
          p_entidade: string
          p_escopo: string
          p_expira_seg: number
          p_refresh_token: string
          p_usuario?: string
        }
        Returns: undefined
      }
      fn_bling_importacoes: {
        Args: { p_entidade: string; p_limite?: number }
        Returns: {
          bling_id: number
          compra_id: string
          estado: string
          mensagem: string
          numero: string
          origem: string
          processada_em: string
          recebida_em: string
          tipo: number
          ultima_varredura_em: string
          venda_balcao_id: string
        }[]
      }
      fn_bling_iniciar: {
        Args: { p_entidade: string; p_usuario: string; p_voltar_para: string }
        Returns: {
          chave: string
          state: string
        }[]
      }
      fn_bling_nota_receber: {
        Args: { p_bling_id: number; p_entidade: string; p_origem: string }
        Returns: boolean
      }
      fn_bling_nota_resultado: {
        Args: {
          p_bling_id: number
          p_chave?: string
          p_compra?: string
          p_entidade: string
          p_estado: string
          p_mensagem: string
          p_numero?: string
          p_tipo?: number
          p_venda?: string
        }
        Returns: undefined
      }
      fn_bling_notas_a_refazer: {
        Args: { p_entidade: string }
        Returns: {
          bling_id: number
        }[]
      }
      fn_bling_notas_estado: {
        Args: { p_entidade: string; p_ids: number[] }
        Returns: {
          bling_id: number
          estado: string
        }[]
      }
      fn_bling_situacao: {
        Args: Record<PropertyKey, never>
        Returns: {
          conectado: boolean
          conectado_em: string
          entidade_id: string
          refresh_expira_em: string
          renovado_em: string
          ultimo_erro: string
        }[]
      }
      fn_bling_varredura_feita: {
        Args: { p_ate: string; p_entidade: string }
        Returns: undefined
      }
      fn_bling_vendas_a_completar: {
        Args: { p_entidade: string; p_limite?: number }
        Returns: {
          bling_id: number
          chave: string
          venda_id: string
        }[]
      }
      fn_brl: { Args: { v: number }; Returns: string }
      fn_cadastrar_usuario: {
        Args: {
          p_email: string
          p_nome: string
          p_papel: Database["public"]["Enums"]["papel_usuario"]
        }
        Returns: string
      }
      fn_cancelar_transferencia: {
        Args: { p_motivo: string; p_transferencia: string }
        Returns: undefined
      }
      fn_categoria_da_venda: { Args: { p_cliente: string }; Returns: string }
      fn_categorizar_extrato: {
        Args: { p_conta: string }
        Returns: {
          categoria_id: string
          data: string
          extrato_item_id: string
          fixa_descricao: string
          fixa_id: string
          natureza: Database["public"]["Enums"]["natureza_lancamento"]
          sugestao_confianca: string
          sugestao_ids: string[]
          sugestao_texto: string
          sugestao_tipo: string
          texto: string
          valor: number
        }[]
      }
      fn_compra_faltando: { Args: { p_compra: string }; Returns: string[] }
      fn_compra_tem_parte: {
        Args: { p_compra: string; p_parte: string }
        Returns: boolean
      }
      fn_conciliar_automatico: {
        Args: { p_conta: string; p_tolerancia_dias?: number }
        Returns: number
      }
      fn_conciliar_extrato: {
        Args: { p_baixas: string[]; p_extrato: string }
        Returns: number
      }
      fn_cotacao: {
        Args: { p_data: string; p_metal: Database["public"]["Enums"]["metal"] }
        Returns: number
      }
      fn_definir_teores_compra: {
        Args: { p_compra_id: string; p_itens: Json }
        Returns: undefined
      }
      fn_demanda_visivel: {
        Args: {
          p_criado_por: string
          p_entidade: string
          p_responsavel: string
        }
        Returns: boolean
      }
      fn_editar_movimento: {
        Args: {
          p_baixa_id: string
          p_data: string
          p_descricao: string
          p_valor: number
        }
        Returns: undefined
      }
      fn_empresas_do_usuario: { Args: { p_usuario: string }; Returns: string[] }
      fn_excluir_movimento: {
        Args: { p_baixa_id: string; p_motivo?: string }
        Returns: undefined
      }
      fn_excluir_remessa: { Args: { p_remessa: string }; Returns: number }
      fn_excluir_remessa_avulsa: { Args: { p_id: string }; Returns: undefined }
      fn_exigir_operador: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      fn_extrato_para_conciliar: {
        Args: { p_extrato: string }
        Returns: {
          conta_id: string
          data: string
          entidade_id: string
          natureza: Database["public"]["Enums"]["natureza_lancamento"]
          valor: number
        }[]
      }
      fn_garantir_cliente: { Args: { p_cliente: Json }; Returns: string }
      fn_gerar_demandas_mes: {
        Args: { p_competencia?: string; p_modelo?: string }
        Returns: number
      }
      fn_gerar_lancamentos_fixos: {
        Args: { p_competencia?: string; p_modelo?: string }
        Returns: number
      }
      fn_hoje_brasilia: { Args: Record<PropertyKey, never>; Returns: string }
      fn_importar_compra_nfe: {
        Args: { p_compra: Json; p_entidade: string; p_vendedor: Json }
        Returns: {
          compra_id: string
          mensagem: string
          situacao: string
        }[]
      }
      fn_importar_venda_nfe: {
        Args: {
          p_cliente: Json
          p_entidade: string
          p_itens: Json
          p_venda: Json
        }
        Returns: string
      }
      fn_lacunas_nf: {
        Args: { p_competencia: string; p_entidade: string }
        Returns: {
          faltando: number
          nf_ate: number
          nf_de: number
        }[]
      }
      fn_lancar_pelo_extrato: { Args: { p_itens: Json }; Returns: number }
      fn_nome_usuario: { Args: { p_id: string }; Returns: string }
      fn_painel_diario: {
        Args: { p_ate?: string; p_de?: string; p_entidade: string }
        Returns: {
          dia: string
          entradas: number
          saidas: number
          vendas: number
        }[]
      }
      fn_painel_periodo: {
        Args: { p_ate?: string; p_de?: string; p_entidade: string }
        Returns: {
          alertas_aviso: number
          alertas_bloqueio: number
          caixa_data_fim: string
          caixa_data_inicio: string
          compras_peso_g: number
          compras_qtd: number
          compras_valor: number
          contas_abertas: number
          entradas: number
          extrato_a_conciliar: number
          pagar_a_vencer: number
          pagar_previsto: number
          pagar_quitado: number
          pagar_titulos: number
          pagar_vencido: number
          receber_a_vencer: number
          receber_previsto: number
          receber_quitado: number
          receber_titulos: number
          receber_vencido: number
          saidas: number
          saldo_fim: number
          saldo_inicio: number
          vendas_qtd: number
          vendas_valor: number
        }[]
      }
      fn_papel_atual: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["papel_usuario"]
      }
      fn_parametro: {
        Args: { p_chave: string; p_data?: string }
        Returns: number
      }
      fn_pct: { Args: { casas?: number; v: number }; Returns: string }
      fn_pessoas_demanda: {
        Args: Record<PropertyKey, never>
        Returns: {
          ativo: boolean
          entidades: string[]
          id: string
          nome: string
          papel: Database["public"]["Enums"]["papel_usuario"]
        }[]
      }
      fn_pf_resumo: {
        Args: { p_ate: string; p_de: string; p_entidade: string }
        Returns: Json
      }
      fn_pode_anexar_caminho: { Args: { p_caminho: string }; Returns: boolean }
      fn_pode_anexar_compra: { Args: { p_compra: string }; Returns: boolean }
      fn_pode_executar: { Args: Record<PropertyKey, never>; Returns: boolean }
      fn_pode_ler: { Args: Record<PropertyKey, never>; Returns: boolean }
      fn_pode_ver_demanda: { Args: { p_demanda: string }; Returns: boolean }
      fn_pode_ver_demanda_caminho: {
        Args: { p_caminho: string }
        Returns: boolean
      }
      fn_pode_ver_entidade: { Args: { p_entidade: string }; Returns: boolean }
      fn_prazo_modelo: {
        Args: { p_competencia: string; p_dia: number; p_dia_util: boolean }
        Returns: string
      }
      fn_projecao_caixa: {
        Args: { p_dias?: number; p_entidade: string }
        Returns: {
          data: string
          entradas: number
          resultado_dia: number
          saidas: number
          saldo_projetado: number
        }[]
      }
      fn_promover_admins_iniciais: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      fn_registrar_remessa: {
        Args: {
          p_adicionais?: Json
          p_comprador?: string
          p_comprador_nome?: string
          p_compras: string[]
          p_entidade: string
          p_metal?: string
        }
        Returns: number
      }
      fn_regra_categoria: {
        Args: {
          p_entidade: string
          p_natureza: Database["public"]["Enums"]["natureza_lancamento"]
          p_texto: string
        }
        Returns: string
      }
      fn_remessa_adicionar: {
        Args: {
          p_descricao: string
          p_gramas: number
          p_remessa: string
          p_teor: number
        }
        Returns: string
      }
      fn_remessa_chave_comprador: {
        Args: { p_id: string; p_nome: string }
        Returns: string
      }
      fn_remessa_inserir_adicional: {
        Args: {
          p_descricao: string
          p_gramas: number
          p_remessa: string
          p_teor: number
        }
        Returns: string
      }
      fn_remessa_pendencias: {
        Args: {
          p_ate?: string
          p_compras?: string[]
          p_de?: string
          p_entidade: string
        }
        Returns: {
          balanca: number
          compra_id: string
          comprador_id: string
          comprador_nome: string
          comprovantes: number
          data: string
          documentos: number
          enviado: boolean
          faltando: string[]
          nf_entrada: string
          notas: number
          pessoa_nome: string
          remessa_comprador: string
          remessa_ouro: number
          remessa_outros: number
          tem_chave: boolean
          ultima_remessa: number
        }[]
      }
      fn_remessa_remover_adicional: {
        Args: { p_adicional: string }
        Returns: undefined
      }
      fn_remessas: {
        Args: { p_entidade: string }
        Returns: {
          comprador: string
          comprador_documento: string
          comprador_id: string
          compras: string[]
          criada_em: string
          criada_por: string
          enviada_em: string
          id: string
          incompletas: number
          metal: string
          numero: number
          observacao: string
          situacao: string
        }[]
      }
      fn_rotulo_situacao_demanda: { Args: { p: string }; Returns: string }
      fn_salvar_remessa_avulsa: {
        Args: {
          p_entidade: string
          p_id: string
          p_itens: Json
          p_nome: string
          p_observacao?: string
        }
        Returns: string
      }
      fn_situacao_remessa: {
        Args: { p_enviada_em?: string; p_remessa: string; p_situacao: string }
        Returns: undefined
      }
      fn_sugestoes_extrato: {
        Args: { p_conta: string }
        Returns: {
          candidatos: number
          confianca: string
          descricao: string
          extrato_item_id: string
          ids: string[]
          tipo: string
        }[]
      }
      fn_teores_periodo: {
        Args: { p_ate?: string; p_de?: string; p_entidade: string }
        Returns: {
          compras: number
          gramas_brutas: number
          gramas_finas: number
          metal: string
          ordem: number
          rotulo: string
          teor_id: number
        }[]
      }
      fn_transferir: {
        Args: {
          p_conta_destino: string
          p_conta_origem: string
          p_data: string
          p_descricao?: string
          p_valor: number
        }
        Returns: string
      }
      fn_usuarios: {
        Args: Record<PropertyKey, never>
        Returns: {
          ativo: boolean
          email: string
          entidades: string[]
          id: string
          nome: string
          papel: Database["public"]["Enums"]["papel_usuario"]
          ultimo_acesso: string
        }[]
      }
      fn_verificar_levas_sem_apuracao: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      immutable_unaccent: { Args: { "": string }; Returns: string }
      is_admin: { Args: Record<PropertyKey, never>; Returns: boolean }
      pode_consultar: { Args: Record<PropertyKey, never>; Returns: boolean }
      pode_operar: { Args: Record<PropertyKey, never>; Returns: boolean }
      pode_supervisionar: { Args: Record<PropertyKey, never>; Returns: boolean }
      show_limit: { Args: Record<PropertyKey, never>; Returns: number }
      show_trgm: { Args: { "": string }; Returns: string[] }
      unaccent: { Args: { "": string }; Returns: string }
    }
    Enums: {
      forma_pagamento:
        | "pix"
        | "ted"
        | "dinheiro"
        | "pix_dinheiro"
        | "ted_dinheiro"
      metal: "ouro" | "prata" | "platina" | "outros"
      natureza_lancamento: "pagar" | "receber"
      papel_usuario: "admin" | "operador" | "dono" | "funcionario"
      prioridade_demanda: "normal" | "alta" | "urgente"
      severidade: "aviso" | "bloqueio"
      situacao_atendimento:
        | "recebido"
        | "em_lancamento"
        | "lancado"
        | "descartado"
      situacao_compra: "rascunho" | "confirmada" | "cancelada"
      situacao_demanda: "pendente" | "em_andamento" | "concluida" | "cancelada"
      situacao_leva: "aberta" | "enviada" | "apurada" | "liquidada"
      tipo_documento:
        | "danfe_entrada"
        | "identidade"
        | "comprovante_pagamento"
        | "foto_balanca"
        | "ficha_cadastral"
        | "outro"
      tipo_entidade: "pf" | "pj"
      tipo_evento_demanda:
        | "criada"
        | "situacao"
        | "responsavel"
        | "prazo"
        | "comentario"
        | "anexo"
      tipo_pessoa: "pf" | "pj"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      forma_pagamento: [
        "pix",
        "ted",
        "dinheiro",
        "pix_dinheiro",
        "ted_dinheiro",
      ],
      metal: ["ouro", "prata", "platina", "outros"],
      natureza_lancamento: ["pagar", "receber"],
      papel_usuario: ["admin", "operador", "dono", "funcionario"],
      prioridade_demanda: ["normal", "alta", "urgente"],
      severidade: ["aviso", "bloqueio"],
      situacao_atendimento: [
        "recebido",
        "em_lancamento",
        "lancado",
        "descartado",
      ],
      situacao_compra: ["rascunho", "confirmada", "cancelada"],
      situacao_demanda: ["pendente", "em_andamento", "concluida", "cancelada"],
      situacao_leva: ["aberta", "enviada", "apurada", "liquidada"],
      tipo_documento: [
        "danfe_entrada",
        "identidade",
        "comprovante_pagamento",
        "foto_balanca",
        "ficha_cadastral",
        "outro",
      ],
      tipo_entidade: ["pf", "pj"],
      tipo_evento_demanda: [
        "criada",
        "situacao",
        "responsavel",
        "prazo",
        "comentario",
        "anexo",
      ],
      tipo_pessoa: ["pf", "pj"],
    },
  },
} as const
