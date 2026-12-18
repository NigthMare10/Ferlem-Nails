<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('appointment_deposits', function (Blueprint $table) {
            $table->enum('payment_method', ['cash', 'card', 'transfer'])->change();
        });
    }

    public function down(): void
    {
        if (! Schema::hasTable('appointment_deposits')) {
            return;
        }
        if (DB::table('appointment_deposits')->where('payment_method', 'transfer')->exists()) {
            throw new RuntimeException('No se puede retirar Transferencia mientras existan adelantos que la utilizan.');
        }
        Schema::table('appointment_deposits', function (Blueprint $table) {
            $table->enum('payment_method', ['cash', 'card'])->change();
        });
    }
};
